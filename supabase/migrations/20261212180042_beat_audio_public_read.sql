CREATE POLICY beat_audio_public_read
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'beat-audio');