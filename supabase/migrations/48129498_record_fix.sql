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

-- ============================================================
-- 0. Таблицы (если ещё нет)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.beat_xp_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  beat_id UUID NOT NULL REFERENCES public.beats(id) ON DELETE CASCADE,
  claim_type TEXT NOT NULL CHECK (claim_type IN ('listen', 'like')),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, beat_id, claim_type)
);

CREATE TABLE IF NOT EXISTS public.beat_listens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  beat_id UUID NOT NULL REFERENCES public.beats(id) ON DELETE CASCADE,
  listener_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  listened_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_xp_claims_user_beat
  ON public.beat_xp_claims(user_id, beat_id, claim_type);

CREATE INDEX IF NOT EXISTS idx_listens_beat_listener
  ON public.beat_listens(beat_id, listener_id, listened_at DESC);

-- ============================================================
-- 1. claim_beat_xp (XP за прослушивание)
-- ============================================================
CREATE OR REPLACE FUNCTION public.claim_beat_xp(
  p_beat_id UUID,
  p_daily_unique BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_already BOOLEAN;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  IF EXISTS (SELECT 1 FROM public.beats WHERE id = p_beat_id AND user_id = v_user) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'own_beat');
  END IF;

  IF p_daily_unique THEN
    SELECT EXISTS (
      SELECT 1 FROM public.beat_xp_claims
      WHERE user_id = v_user AND beat_id = p_beat_id AND claim_type = 'listen'
        AND claimed_at >= DATE_TRUNC('day', NOW())
    ) INTO v_already;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.beat_xp_claims
      WHERE user_id = v_user AND beat_id = p_beat_id AND claim_type = 'listen'
    ) INTO v_already;
  END IF;

  IF v_already THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_claimed');
  END IF;

  INSERT INTO public.beat_xp_claims (user_id, beat_id, claim_type, claimed_at)
  VALUES (v_user, p_beat_id, 'listen', NOW())
  ON CONFLICT (user_id, beat_id, claim_type)
  DO UPDATE SET claimed_at = NOW();

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.claim_beat_xp(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_beat_xp(UUID, BOOLEAN) TO service_role;

-- ============================================================
-- 2. claim_like_xp (XP за лайк, один раз навсегда)
-- ============================================================
CREATE OR REPLACE FUNCTION public.claim_like_xp(p_beat_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_liked BOOLEAN;
  v_already BOOLEAN;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.beat_likes
    WHERE beat_id = p_beat_id AND user_id = v_user
  ) INTO v_liked;

  IF NOT v_liked THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_liked');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.beat_xp_claims
    WHERE user_id = v_user AND beat_id = p_beat_id AND claim_type = 'like'
  ) INTO v_already;

  IF v_already THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_claimed');
  END IF;

  INSERT INTO public.beat_xp_claims (user_id, beat_id, claim_type, claimed_at)
  VALUES (v_user, p_beat_id, 'like', NOW())
  ON CONFLICT (user_id, beat_id, claim_type) DO NOTHING;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.claim_like_xp(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_like_xp(UUID) TO service_role;

-- ============================================================
-- 3. record_unique_play_30d (уникальное прослушивание за 30 дней)
-- ============================================================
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

GRANT EXECUTE ON FUNCTION public.record_unique_play_30d(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_unique_play_30d(UUID) TO service_role;

-- ============================================================
-- 4. Перезагрузка схемы PostgREST (критично!)
-- ============================================================
NOTIFY pgrst, 'reload schema';