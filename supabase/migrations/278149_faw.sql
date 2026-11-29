-- Таблица для учёта XP
CREATE TABLE IF NOT EXISTS beat_xp_claims (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  beat_id UUID NOT NULL REFERENCES beats(id) ON DELETE CASCADE,
  claim_type TEXT NOT NULL DEFAULT 'listen' CHECK (claim_type IN ('listen', 'like')),
  claimed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(user_id, beat_id, claim_type)
);

-- Функция для прослушивания
CREATE OR REPLACE FUNCTION claim_beat_xp(p_beat_id UUID, p_daily_unique BOOLEAN DEFAULT FALSE)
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

  IF EXISTS (SELECT 1 FROM beats WHERE id = p_beat_id AND user_id = v_user) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'own_beat');
  END IF;

  IF p_daily_unique THEN
    SELECT EXISTS (
      SELECT 1 FROM beat_xp_claims
      WHERE user_id = v_user AND beat_id = p_beat_id AND claim_type = 'listen'
        AND claimed_at >= DATE_TRUNC('day', NOW())
    ) INTO v_already;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM beat_xp_claims
      WHERE user_id = v_user AND beat_id = p_beat_id AND claim_type = 'listen'
    ) INTO v_already;
  END IF;

  IF v_already THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_claimed');
  END IF;

  INSERT INTO beat_xp_claims (user_id, beat_id, claim_type, claimed_at)
  VALUES (v_user, p_beat_id, 'listen', NOW())
  ON CONFLICT (user_id, beat_id, claim_type) DO UPDATE
    SET claimed_at = NOW()
    WHERE NOT EXISTS (
      SELECT 1 FROM beat_xp_claims
      WHERE user_id = v_user AND beat_id = p_beat_id AND claim_type = 'listen'
        AND claimed_at >= DATE_TRUNC('day', NOW())
    );

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION claim_beat_xp(UUID, BOOLEAN) TO authenticated;

-- Функция для лайка
CREATE OR REPLACE FUNCTION claim_like_xp(p_beat_id UUID)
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
    SELECT 1 FROM beat_likes WHERE beat_id = p_beat_id AND user_id = v_user
  ) INTO v_liked;

  IF NOT v_liked THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_liked');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM beat_xp_claims
    WHERE user_id = v_user AND beat_id = p_beat_id AND claim_type = 'like'
  ) INTO v_already;

  IF v_already THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_claimed');
  END IF;

  INSERT INTO beat_xp_claims (user_id, beat_id, claim_type, claimed_at)
  VALUES (v_user, p_beat_id, 'like', NOW())
  ON CONFLICT (user_id, beat_id, claim_type) DO NOTHING;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION claim_like_xp(UUID) TO authenticated;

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