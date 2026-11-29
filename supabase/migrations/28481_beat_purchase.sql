CREATE TABLE IF NOT EXISTS beat_purchases (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  beat_id UUID NOT NULL REFERENCES beats(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  price_paid INT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('gem', 'coin')),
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
  v_currency TEXT;
  v_author_received INT;
  v_buyer_balance INT;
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

  -- Уже куплен?
  IF EXISTS (SELECT 1 FROM beat_purchases WHERE beat_id = p_beat_id AND buyer_id = v_buyer) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_purchased');
  END IF;

  IF v_beat.price_gem > 0 THEN
    v_price := v_beat.price_gem;
    v_currency := 'gem';
  ELSIF v_beat.price_coin > 0 THEN
    v_price := v_beat.price_coin;
    v_currency := 'coin';
  ELSE
    RETURN jsonb_build_object('ok', false, 'reason', 'free_beat');
  END IF;

  IF v_currency = 'gem' THEN
    SELECT donate_coins INTO v_buyer_balance FROM profiles WHERE id = v_buyer;
    IF v_buyer_balance < v_price THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'insufficient');
    END IF;
    UPDATE profiles SET donate_coins = donate_coins - v_price WHERE id = v_buyer;
  ELSE
    SELECT coins INTO v_buyer_balance FROM profiles WHERE id = v_buyer;
    IF v_buyer_balance < v_price THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'insufficient');
    END IF;
    UPDATE profiles SET coins = coins - v_price WHERE id = v_buyer;
  END IF;

  v_author_received := FLOOR(v_price * 0.9);
  IF v_currency = 'gem' THEN
    UPDATE profiles SET donate_coins = donate_coins + v_author_received WHERE id = v_beat.user_id;
  ELSE
    UPDATE profiles SET coins = coins + v_author_received WHERE id = v_beat.user_id;
  END IF;

  INSERT INTO beat_purchases (beat_id, buyer_id, price_paid, currency)
  VALUES (p_beat_id, v_buyer, v_price, v_currency);

  RETURN jsonb_build_object('ok', true, 'author_received', v_author_received, 'currency', v_currency);
END;
$$;

GRANT EXECUTE ON FUNCTION purchase_beat(UUID) TO authenticated;