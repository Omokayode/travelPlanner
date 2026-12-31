-- 1.13.1: Settings → Your photos (albums and phones by date)
ALTER TABLE "AppSettings" ADD COLUMN "photoRules" JSONB;
