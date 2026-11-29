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


CREATE OR REPLACE FUNCTION get_trending_beats(p_limit int DEFAULT 150)
RETURNS TABLE (
  rank_position int,
  beat_id uuid,
  creator_id uuid,
  title text,
  genre text,
  bpm int,
  cover_url text,
  audio_url text,
  data jsonb,
  play_count int,
  monthly_plays int,
  likes_count int,
  boost_points int,
  score int,
  top3_until timestamptz,
  boost_until timestamptz,
  is_eternal boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH UniquePlays AS (
    -- Уникальные прослушивания за 30 дней (для рейтинга)
    SELECT bl.beat_id, COUNT(DISTINCT bl.listener_id)::int as unique_plays
    FROM beat_listens bl
    WHERE bl.listened_at >= NOW() - INTERVAL '30 days'
    GROUP BY bl.beat_id
  ),
  TotalPlays AS (
    -- Общие прослушивания за всё время (из таблицы beats)
    SELECT b.id as beat_id, b.play_count
    FROM beats b
  ),
  TotalLikes AS (
    SELECT bl.beat_id, COUNT(bl.id)::int as total_likes
    FROM beat_likes bl
    GROUP BY bl.beat_id
  ),
  ActiveBoosts AS (
    SELECT beat_id,
      COALESCE(SUM(boost_points), 0)::int as total_boost,
      MAX(CASE WHEN boost_type = 'top3' THEN expires_at END) as top3_until,
      MAX(CASE WHEN boost_type != 'top3' THEN expires_at END) as boost_until,
      BOOL_OR(is_eternal) as is_eternal
    FROM beat_boosts
    WHERE expires_at > NOW() OR is_eternal = true
    GROUP BY beat_id
  )
  SELECT
    ROW_NUMBER() OVER (
      ORDER BY (COALESCE(up.unique_plays, 0) + (COALESCE(tl.total_likes, 0) * 3) + COALESCE(ab.total_boost, 0)) DESC, b.created_at DESC
    )::int as rank_position,
    b.id as beat_id,
    b.user_id as creator_id,
    b.title, b.genre, b.bpm, b.cover_url, b.audio_url, b.data,
    COALESCE(tp.play_count, 0) as play_count,  -- общие прослушивания за всё время
    COALESCE(up.unique_plays, 0) as monthly_plays,  -- уникальные за 30 дней
    COALESCE(tl.total_likes, 0) as likes_count,
    COALESCE(ab.total_boost, 0) as boost_points,
    (COALESCE(up.unique_plays, 0) + (COALESCE(tl.total_likes, 0) * 3) + COALESCE(ab.total_boost, 0)) as score,
    ab.top3_until, ab.boost_until,
    COALESCE(ab.is_eternal, false) as is_eternal
  FROM beats b
  LEFT JOIN UniquePlays up ON b.id = up.beat_id
  LEFT JOIN TotalPlays tp ON b.id = tp.beat_id
  LEFT JOIN TotalLikes tl ON b.id = tl.beat_id
  LEFT JOIN ActiveBoosts ab ON b.id = ab.beat_id
  WHERE b.is_public = true
  ORDER BY score DESC, b.created_at DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_trending_beats(int) TO authenticated;
NOTIFY pgrst, 'reload schema';