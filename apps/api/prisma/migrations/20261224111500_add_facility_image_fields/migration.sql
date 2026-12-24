-- Add optional private object storage image references to facilities
ALTER TABLE "facilities"
  ADD COLUMN IF NOT EXISTS "image_bucket" TEXT,
  ADD COLUMN IF NOT EXISTS "image_object_path" TEXT,
  ADD COLUMN IF NOT EXISTS "image_mime_type" TEXT;
