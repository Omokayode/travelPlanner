-- AI arranges each day from the real places (Settings → AI), off by default
ALTER TABLE "AppSettings" ADD COLUMN "aiArrangeDays" BOOLEAN NOT NULL DEFAULT false;
