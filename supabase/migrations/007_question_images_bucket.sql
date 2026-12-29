-- ============================================================
-- Migration: Supabase Storage bucket for question images
-- Creates public bucket `question-images` with safe policies.
-- ============================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'question-images',
  'question-images',
  true,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO NOTHING;

-- Allow anyone to read uploaded question images
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Public read access for question-images'
  ) THEN
    CREATE POLICY "Public read access for question-images"
      ON storage.objects FOR SELECT
      USING (bucket_id = 'question-images');
  END IF;
END $$;

-- Allow authenticated admins to upload/delete images
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Admins can upload question-images'
  ) THEN
    CREATE POLICY "Admins can upload question-images"
      ON storage.objects FOR INSERT
      TO authenticated
      WITH CHECK (bucket_id = 'question-images' AND public.is_admin());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Admins can delete question-images'
  ) THEN
    CREATE POLICY "Admins can delete question-images"
      ON storage.objects FOR DELETE
      TO authenticated
      USING (bucket_id = 'question-images' AND public.is_admin());
  END IF;
END $$;
