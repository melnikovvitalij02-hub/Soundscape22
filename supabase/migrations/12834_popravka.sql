-- ============================================================
-- 1. Таблица прослушиваний (если ещё нет)
-- ============================================================
CREATE TABLE IF NOT EXISTS beat_listens (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  beat_id UUID NOT NULL REFERENCES beats(id) ON DELETE CASCADE,
  listener_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  listened_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_listens_beat ON beat_listens(beat_id);
CREATE INDEX IF NOT EXISTS idx_listens_listener ON beat_listens(listener_id);
CREATE INDEX IF NOT EXISTS idx_listens_recent ON beat_listens(listened_at) 
  WHERE listened_at >= NOW() - INTERVAL '30 days';

-- ============================================================
-- 2. Функция записи уникального прослушивания (30 дней)
-- ============================================================
CREATE OR REPLACE FUNCTION record_unique_play_30d(p_beat_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listener UUID := auth.uid();
  v_last_listen TIMESTAMP WITH TIME ZONE;
BEGIN
  IF v_listener IS NULL THEN
    RETURN jsonb_build_object('counted', false);
  END IF;

  SELECT MAX(listened_at) INTO v_last_listen
  FROM beat_listens
  WHERE beat_id = p_beat_id AND listener_id = v_listener;

  IF v_last_listen IS NULL OR v_last_listen < NOW() - INTERVAL '30 days' THEN
    INSERT INTO beat_listens (beat_id, listener_id, listened_at)
    VALUES (p_beat_id, v_listener, NOW());

    UPDATE beats SET play_count = play_count + 1 WHERE id = p_beat_id;

    RETURN jsonb_build_object('counted', true);
  ELSE
    RETURN jsonb_build_object('counted', false);
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION record_unique_play_30d(UUID) TO authenticated;

-- ============================================================
-- 3. Функция для гостей (без наград)
-- ============================================================
CREATE OR REPLACE FUNCTION count_anon_play(p_beat_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE beats SET play_count = play_count + 1 WHERE id = p_beat_id;
$$;

GRANT EXECUTE ON FUNCTION count_anon_play(UUID) TO anon, authenticated;

-- ============================================================
-- 4. Функция массового получения уникальных счётчиков
-- ============================================================
CREATE OR REPLACE FUNCTION get_unique_play_count_batch(p_beat_ids UUID[])
RETURNS TABLE(beat_id UUID, unique_plays INT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT bl.beat_id, COUNT(DISTINCT bl.listener_id)::INT as unique_plays
  FROM beat_listens bl
  WHERE bl.beat_id = ANY(p_beat_ids)
  GROUP BY bl.beat_id;
$$;

GRANT EXECUTE ON FUNCTION get_unique_play_count_batch(UUID[]) TO authenticated;

-- ============================================================
-- 5. Функция массового получения месячных прослушиваний
-- ============================================================
CREATE OR REPLACE FUNCTION get_monthly_play_count_batch(p_beat_ids UUID[])
RETURNS TABLE(beat_id UUID, monthly_plays INT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT bl.beat_id, COUNT(DISTINCT bl.listener_id)::INT as monthly_plays
  FROM beat_listens bl
  WHERE bl.beat_id = ANY(p_beat_ids)
    AND bl.listened_at >= NOW() - INTERVAL '30 days'
  GROUP BY bl.beat_id;
$$;

GRANT EXECUTE ON FUNCTION get_monthly_play_count_batch(UUID[]) TO authenticated;

-- ============================================================
-- 6. Функция get_trending_beats с monthly_plays
-- ============================================================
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
    SELECT bl.beat_id, COUNT(DISTINCT bl.listener_id)::int as unique_plays
    FROM beat_listens bl
    WHERE bl.listened_at >= NOW() - INTERVAL '30 days'
    GROUP BY bl.beat_id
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
    COALESCE(up.unique_plays, 0) as play_count,
    COALESCE(up.unique_plays, 0) as monthly_plays,
    COALESCE(tl.total_likes, 0) as likes_count,
    COALESCE(ab.total_boost, 0) as boost_points,
    (COALESCE(up.unique_plays, 0) + (COALESCE(tl.total_likes, 0) * 3) + COALESCE(ab.total_boost, 0)) as score,
    ab.top3_until, ab.boost_until,
    COALESCE(ab.is_eternal, false) as is_eternal
  FROM beats b
  LEFT JOIN UniquePlays up ON b.id = up.beat_id
  LEFT JOIN TotalLikes tl ON b.id = tl.beat_id
  LEFT JOIN ActiveBoosts ab ON b.id = ab.beat_id
  WHERE b.is_public = true
  ORDER BY score DESC, b.created_at DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_trending_beats(int) TO authenticated;