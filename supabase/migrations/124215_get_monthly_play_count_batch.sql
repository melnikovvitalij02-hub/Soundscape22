CREATE OR REPLACE FUNCTION get_monthly_play_count_batch(p_beat_ids UUID[])
RETURNS TABLE(beat_id UUID, monthly_plays INT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT bl.beat_id, COUNT(DISTINCT bl.listener_id)::INT
  FROM beat_listens bl
  WHERE bl.beat_id = ANY(p_beat_ids)
    AND bl.listened_at >= NOW() - INTERVAL '30 days'
  GROUP BY bl.beat_id;
$$;
GRANT EXECUTE ON FUNCTION get_monthly_play_count_batch(UUID[]) TO authenticated;