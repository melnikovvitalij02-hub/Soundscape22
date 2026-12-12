CREATE OR REPLACE FUNCTION public.attach_audio_to_own_beat(p_beat_id uuid, p_audio_url text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;
  IF p_audio_url IS NULL OR length(p_audio_url) = 0 OR length(p_audio_url) > 500 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_url');
  END IF;
  UPDATE public.beats
  SET audio_url = p_audio_url
  WHERE id = p_beat_id AND user_id = v_user;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found_or_not_owner');
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.attach_audio_to_own_beat(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attach_audio_to_own_beat(uuid, text) TO authenticated;