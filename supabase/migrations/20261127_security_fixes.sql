-- ============================================================
-- ПОЛНАЯ ЗАЩИТА ОТ УЯЗВИМОСТЕЙ
-- ============================================================

-- ============================================================
-- 1. UNIQUE constraint на username (защита от race condition)
-- ============================================================
ALTER TABLE profiles 
ADD CONSTRAINT profiles_username_unique UNIQUE (username);

-- ============================================================
-- 2. RLS-политика для profiles — запрет изменения критических полей
-- ============================================================
DROP POLICY IF EXISTS "profiles_update_own" ON profiles;
DROP POLICY IF EXISTS "users_can_update_own_profile" ON profiles;
DROP POLICY IF EXISTS "profiles_update_own_safe" ON profiles;
DROP POLICY IF EXISTS "profiles_update_own_no_avatar" ON profiles;

CREATE POLICY "profiles_update_restricted"
ON profiles FOR UPDATE
TO authenticated
USING (auth.uid() = id)
WITH CHECK (
  auth.uid() = id
  -- Запрещаем менять критические поля напрямую
  AND OLD.coins = coins
  AND OLD.donate_coins = donate_coins
  AND OLD.is_premium = is_premium
  AND OLD.premium_expires_at = premium_expires_at
  AND OLD.level = level
  AND OLD.xp = xp
  AND OLD.earned_coins = earned_coins
  AND OLD.total_donate_purchased = total_donate_purchased
);

-- ============================================================
-- 3. RPC: безопасное обновление профиля (только username, bio, avatar_url)
-- ============================================================
CREATE OR REPLACE FUNCTION update_profile_safe(
  p_username TEXT,
  p_bio TEXT,
  p_avatar_url TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_username_taken BOOLEAN;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  -- Проверка уникальности username
  SELECT EXISTS (
    SELECT 1 FROM profiles 
    WHERE username = p_username AND id != v_user
  ) INTO v_username_taken;

  IF v_username_taken THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'username_taken');
  END IF;

  -- Валидация username
  IF p_username IS NULL OR length(p_username) < 2 OR length(p_username) > 20 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_username');
  END IF;

  IF p_username ~ '[\s]' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'username_no_spaces');
  END IF;

  -- Обновляем только разрешённые поля
  UPDATE profiles
  SET username = p_username,
      bio = p_bio,
      avatar_url = p_avatar_url,
      updated_at = NOW()
  WHERE id = v_user;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION update_profile_safe(TEXT, TEXT, TEXT) TO authenticated;

-- ============================================================
-- 4. RPC: экипировка аватарки из магазина (с проверкой покупки)
-- ============================================================
CREATE OR REPLACE FUNCTION equip_avatar_from_shop(p_avatar_shop_item_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_item RECORD;
  v_owned BOOLEAN;
  v_safe_url TEXT;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  -- Получаем данные аватарки
  SELECT * INTO v_item FROM avatar_shop_items WHERE id = p_avatar_shop_item_id;
  IF v_item IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'item_not_found');
  END IF;

  -- Проверяем покупку
  SELECT EXISTS (
    SELECT 1 FROM user_avatars
    WHERE user_id = v_user AND avatar_shop_item_id = p_avatar_shop_item_id
  ) INTO v_owned;

  IF NOT v_owned THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_owned');
  END IF;

  -- Валидация URL
  v_safe_url := v_item.image_url;
  IF v_safe_url IS NULL
    OR v_safe_url !~ '^https://'
    OR v_safe_url ~* '(javascript:|data:|vbscript:)'
    OR length(v_safe_url) > 2048
  THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_url');
  END IF;

  -- Обновляем аватарку
  UPDATE profiles
  SET avatar_url = v_safe_url, updated_at = NOW()
  WHERE id = v_user;

  RETURN jsonb_build_object('ok', true, 'avatar_url', v_safe_url);
END;
$$;

GRANT EXECUTE ON FUNCTION equip_avatar_from_shop(UUID) TO authenticated;

-- ============================================================
-- 5. RPC: атомарная публикация комментария на профиле
-- ============================================================
CREATE OR REPLACE FUNCTION post_profile_comment(
  p_profile_user_id UUID,
  p_content TEXT,
  p_coins_spent INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_balance INT;
  v_comment_id UUID;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  -- Проверяем баланс
  SELECT coins INTO v_balance FROM profiles WHERE id = v_user;
  IF v_balance < p_coins_spent THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'insufficient');
  END IF;

  -- Создаём комментарий
  INSERT INTO profile_comments (profile_user_id, author_id, content, coins_spent)
  VALUES (p_profile_user_id, v_user, p_content, p_coins_spent)
  RETURNING id INTO v_comment_id;

  -- Списываем монеты
  UPDATE profiles
  SET coins = coins - p_coins_spent, updated_at = NOW()
  WHERE id = v_user;

  RETURN jsonb_build_object('ok', true, 'comment_id', v_comment_id);
END;
$$;

GRANT EXECUTE ON FUNCTION post_profile_comment(UUID, TEXT, INT) TO authenticated;

-- ============================================================
-- 6. RPC: атомарное изменение видимости бита
-- ============================================================
CREATE OR REPLACE FUNCTION toggle_beat_visibility(p_beat_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_beat RECORD;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  -- Получаем бит и проверяем владельца
  SELECT * INTO v_beat FROM beats WHERE id = p_beat_id;
  IF v_beat IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'beat_not_found');
  END IF;

  IF v_beat.user_id != v_user THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_owner');
  END IF;

  -- Переключаем видимость
  UPDATE beats
  SET is_public = NOT v_beat.is_public, updated_at = NOW()
  WHERE id = p_beat_id;

  RETURN jsonb_build_object('ok', true, 'is_public', NOT v_beat.is_public);
END;
$$;

GRANT EXECUTE ON FUNCTION toggle_beat_visibility(UUID) TO authenticated;

-- ============================================================
-- 7. RPC: атомарное переименование бита
-- ============================================================
CREATE OR REPLACE FUNCTION rename_beat(p_beat_id UUID, p_new_title TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  IF p_new_title IS NULL OR length(p_new_title) < 1 OR length(p_new_title) > 100 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_title');
  END IF;

  UPDATE beats
  SET title = p_new_title, updated_at = NOW()
  WHERE id = p_beat_id AND user_id = v_user;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'beat_not_found_or_not_owner');
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION rename_beat(UUID, TEXT) TO authenticated;

-- ============================================================
-- 8. RPC: атомарное удаление бита
-- ============================================================
CREATE OR REPLACE FUNCTION delete_beat(p_beat_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  DELETE FROM beats WHERE id = p_beat_id AND user_id = v_user;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'beat_not_found_or_not_owner');
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION delete_beat(UUID) TO authenticated;

-- ============================================================
-- 9. RLS-политика для beats — только владелец может менять свои биты
-- ============================================================
DROP POLICY IF EXISTS "beats_update" ON beats;
DROP POLICY IF EXISTS "beats_delete" ON beats;

CREATE POLICY "beats_update_own"
ON beats FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "beats_delete_own"
ON beats FOR DELETE
TO authenticated
USING (auth.uid() = user_id);