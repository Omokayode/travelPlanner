-- 1.11.2: the cameras whose photos count for trips from photos (shared images and screenshots left out)
ALTER TABLE "AppSettings" ADD COLUMN "photoCameras" JSONB;
