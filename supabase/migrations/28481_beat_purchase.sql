CREATE TABLE IF NOT EXISTS beat_purchases (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  beat_id UUID NOT NULL REFERENCES beats(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  price_paid INT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'gem',
  purchased_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(beat_id, buyer_id)
);

CREATE OR REPLACE FUNCTION purchase_beat(p_beat_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_buyer UUID := auth.uid();
  v_beat RECORD;
  v_price INT;
  v_author_recv INT;
  v_bal INT;
BEGIN
  IF v_buyer IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  SELECT * INTO v_beat FROM beats WHERE id = p_beat_id;
  IF v_beat IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'beat_not_found');
  END IF;

  IF v_beat.user_id = v_buyer THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'own_beat');
  END IF;

  IF EXISTS (SELECT 1 FROM beat_purchases WHERE beat_id = p_beat_id AND buyer_id = v_buyer) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_purchased');
  END IF;

  v_price := v_beat.price_gem;
  IF v_price <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'free_beat');
  END IF;

  SELECT donate_coins INTO v_bal FROM profiles WHERE id = v_buyer;
  IF v_bal < v_price THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'insufficient');
  END IF;

  UPDATE profiles SET donate_coins = donate_coins - v_price WHERE id = v_buyer;

  v_author_recv := FLOOR(v_price * 0.9);
  UPDATE profiles SET donate_coins = donate_coins + v_author_recv WHERE id = v_beat.user_id;

  INSERT INTO beat_purchases (beat_id, buyer_id, price_paid, currency)
  VALUES (p_beat_id, v_buyer, v_price, 'gem');

  RETURN jsonb_build_object('ok', true, 'author_received', v_author_recv);
END;
$$;
GRANT EXECUTE ON FUNCTION purchase_beat(UUID) TO authenticated;