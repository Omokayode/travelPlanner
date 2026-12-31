-- 1.13.0: where you lived over time (Settings), and locking a trip (opens in view mode)
ALTER TABLE "AppSettings" ADD COLUMN "homes" JSONB;
ALTER TABLE "Trip" ADD COLUMN "locked" BOOLEAN NOT NULL DEFAULT false;
