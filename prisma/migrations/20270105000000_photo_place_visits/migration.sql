-- 1.16.1: separate visits per place from photos
ALTER TABLE "PhotoPlace" ADD COLUMN "visits" INTEGER NOT NULL DEFAULT 0;
