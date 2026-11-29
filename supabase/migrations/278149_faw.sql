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