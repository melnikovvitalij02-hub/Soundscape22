-- ============================================================
-- Функция публикации бита с проверками и автосохранением
-- ============================================================
CREATE OR REPLACE FUNCTION publish_beat(
  p_title TEXT,
  p_genre TEXT,
  p_bpm INT,
  p_data JSONB,
  p_cover_url TEXT DEFAULT NULL,
  p_audio_url TEXT DEFAULT NULL,
  p_price_gem INT DEFAULT 0,
  p_price_coin INT DEFAULT 0,
  p_download_access TEXT DEFAULT 'premium',
  p_comment_access TEXT DEFAULT 'all',
  p_is_hot BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_is_premium BOOLEAN;
  v_last_publish TIMESTAMP WITH TIME ZONE;
  v_cooldown INTERVAL;
  v_remaining INTERVAL;
  v_beat_id UUID;
BEGIN
  -- 1. Проверка авторизации
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  -- 2. Валидация названия
  IF p_title IS NULL OR length(trim(p_title)) < 1 OR length(trim(p_title)) > 100 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_title');
  END IF;

  -- 3. Проверка Premium при установке цены
  SELECT is_premium INTO v_is_premium FROM profiles WHERE id = v_user;
  
  IF (p_price_gem > 0 OR p_price_coin > 0) AND NOT v_is_premium THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'premium_required');
  END IF;

  -- 4. Проверка кулдауна (3 часа для обычных, 30 минут для Premium)
  v_cooldown := CASE WHEN v_is_premium THEN INTERVAL '30 minutes' ELSE INTERVAL '3 hours' END;
  SELECT MAX(created_at) INTO v_last_publish FROM beats WHERE user_id = v_user;

  IF v_last_publish IS NOT NULL THEN
    v_remaining := v_cooldown - (NOW() - v_last_publish);
    IF v_remaining > INTERVAL '0' THEN
      RETURN jsonb_build_object(
        'ok', false,
        'reason', 'cooldown',
        'remaining_seconds', EXTRACT(EPOCH FROM v_remaining)::INT
      );
    END IF;
  END IF;

  -- 5. Ограничение на количество битов (обычные: 10, Premium: 50)
  DECLARE
    v_beat_count INT;
  BEGIN
    SELECT COUNT(*) INTO v_beat_count FROM beats WHERE user_id = v_user;
    IF NOT v_is_premium AND v_beat_count >= 10 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'beat_limit');
    END IF;
    IF v_is_premium AND v_beat_count >= 50 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'beat_limit');
    END IF;
  END;

  -- 6. Вставка бита
  INSERT INTO beats (
    user_id,
    title,
    genre,
    bpm,
    data,
    cover_url,
    audio_url,
    price_gem,
    price_coin,
    download_access,
    comment_access,
    is_hot,
    is_public,
    play_count,
    created_at
  ) VALUES (
    v_user,
    trim(p_title),
    p_genre,
    LEAST(300, GREATEST(40, p_bpm)),
    p_data,
    p_cover_url,
    p_audio_url,
    CASE WHEN v_is_premium THEN p_price_gem ELSE 0 END,
    CASE WHEN v_is_premium THEN p_price_coin ELSE 0 END,
    p_download_access,
    p_comment_access,
    CASE WHEN v_is_premium THEN p_is_hot ELSE FALSE END,
    TRUE,
    0,
    NOW()
  )
  RETURNING id INTO v_beat_id;

  -- 7. Автосохранение в проекты (чтобы бит появился в "Сохранённых проектах")
  INSERT INTO projects (
    user_id,
    name,
    data,
    genre,
    bpm,
    beat_id,
    created_at,
    updated_at
  ) VALUES (
    v_user,
    trim(p_title),
    p_data,
    p_genre,
    LEAST(300, GREATEST(40, p_bpm)),
    v_beat_id,
    NOW(),
    NOW()
  );

  -- 8. Начисление XP за публикацию
  UPDATE profiles
  SET xp = xp + 10, updated_at = NOW()
  WHERE id = v_user;

  RETURN jsonb_build_object(
    'ok', true,
    'beat_id', v_beat_id,
    'message', 'Бит опубликован и сохранён в проекты'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION publish_beat(
  TEXT, TEXT, INT, JSONB, TEXT, TEXT, INT, INT, TEXT, TEXT, BOOLEAN
) TO authenticated;

-- ============================================================
-- Индексы для ускорения проверки кулдауна
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_beats_user_created ON beats(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_beats_public ON beats(is_public, created_at DESC);