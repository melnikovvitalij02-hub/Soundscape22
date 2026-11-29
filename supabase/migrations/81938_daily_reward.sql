CREATE TABLE IF NOT EXISTS daily_rewards (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  last_claimed_date DATE,
  streak_days INT NOT NULL DEFAULT 0,
  total_coins_earned INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION claim_daily_reward()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_today DATE := CURRENT_DATE;
  v_last_date DATE;
  v_streak INT;
  v_reward INT;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  SELECT last_claimed_date, streak_days INTO v_last_date, v_streak
  FROM daily_rewards WHERE user_id = v_user;

  IF v_last_date = v_today THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_claimed');
  END IF;

  -- Считаем серию
  IF v_last_date = v_today - INTERVAL '1 day' THEN
    v_streak := COALESCE(v_streak, 0) + 1;
  ELSE
    v_streak := 1;
  END IF;

  -- Награда растёт с серией: 10, 20, 30, 40, 50, 50, 50...
  v_reward := LEAST(10 * v_streak, 50);

  INSERT INTO daily_rewards (user_id, last_claimed_date, streak_days, total_coins_earned, updated_at)
  VALUES (v_user, v_today, v_streak, COALESCE((SELECT total_coins_earned FROM daily_rewards WHERE user_id = v_user), 0) + v_reward, NOW())
  ON CONFLICT (user_id) DO UPDATE
    SET last_claimed_date = v_today,
        streak_days = v_streak,
        total_coins_earned = daily_rewards.total_coins_earned + v_reward,
        updated_at = NOW();

  UPDATE profiles SET coins = coins + v_reward WHERE id = v_user;

  RETURN jsonb_build_object('ok', true, 'streak', v_streak, 'reward', v_reward);
END;
$$;

GRANT EXECUTE ON FUNCTION claim_daily_reward() TO authenticated;