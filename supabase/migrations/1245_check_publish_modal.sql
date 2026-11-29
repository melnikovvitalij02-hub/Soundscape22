CREATE OR REPLACE FUNCTION check_publish_cooldown()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_is_premium BOOLEAN;
  v_last TIMESTAMP WITH TIME ZONE;
  v_cooldown INTERVAL;
  v_remaining INTERVAL;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  SELECT is_premium INTO v_is_premium FROM profiles WHERE id = v_user;
  v_cooldown := CASE WHEN v_is_premium THEN INTERVAL '30 minutes' ELSE INTERVAL '3 hours' END;

  SELECT MAX(created_at) INTO v_last FROM beats WHERE user_id = v_user;

  IF v_last IS NULL THEN
    RETURN jsonb_build_object('ok', true);
  END IF;

  v_remaining := v_cooldown - (NOW() - v_last);

  IF v_remaining > INTERVAL '0' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'cooldown',
      'remaining_seconds', EXTRACT(EPOCH FROM v_remaining)::INT);
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;
GRANT EXECUTE ON FUNCTION check_publish_cooldown() TO authenticated;