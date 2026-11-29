-- Удаляем все возможные старые варианты
DROP FUNCTION IF EXISTS public.record_unique_play_30d(UUID);
DROP FUNCTION IF EXISTS public.record_unique_play_30d(uuid);
DROP FUNCTION IF EXISTS public.record_unique_play(UUID);

-- Создаём таблицу прослушиваний, если её нет
CREATE TABLE IF NOT EXISTS public.beat_listens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  beat_id UUID NOT NULL REFERENCES public.beats(id) ON DELETE CASCADE,
  listener_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  listened_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_listens_beat_listener
  ON public.beat_listens(beat_id, listener_id, listened_at DESC);

-- Создаём функцию с точным именем как на фронте
CREATE OR REPLACE FUNCTION public.record_unique_play_30d(p_beat_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listener UUID := auth.uid();
  v_last_listen TIMESTAMPTZ;
BEGIN
  IF v_listener IS NULL THEN
    RETURN jsonb_build_object('counted', false, 'reason', 'not_authenticated');
  END IF;

  -- Нельзя засчитывать прослушивание своего бита
  IF EXISTS (
    SELECT 1 FROM public.beats
    WHERE id = p_beat_id AND user_id = v_listener
  ) THEN
    RETURN jsonb_build_object('counted', false, 'reason', 'own_beat');
  END IF;

  SELECT MAX(listened_at) INTO v_last_listen
  FROM public.beat_listens
  WHERE beat_id = p_beat_id AND listener_id = v_listener;

  IF v_last_listen IS NULL OR v_last_listen < NOW() - INTERVAL '30 days' THEN
    INSERT INTO public.beat_listens (beat_id, listener_id, listened_at)
    VALUES (p_beat_id, v_listener, NOW());

    UPDATE public.beats
    SET play_count = COALESCE(play_count, 0) + 1
    WHERE id = p_beat_id;

    RETURN jsonb_build_object('counted', true);
  ELSE
    RETURN jsonb_build_object('counted', false, 'reason', 'recent_play');
  END IF;
END;
$$;

-- ОБЯЗАТЕЛЬНО даём права обеим ролям
GRANT EXECUTE ON FUNCTION public.record_unique_play_30d(UUID) TO anon;
GRANT EXECUTE ON FUNCTION public.record_unique_play_30d(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_unique_play_30d(UUID) TO service_role;