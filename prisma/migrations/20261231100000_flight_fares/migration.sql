-- 1.11.3: default flight ticket prices (marked as estimates) and the setting for them
ALTER TABLE "Place" ADD COLUMN "travelCostSource" TEXT;
ALTER TABLE "AppSettings" ADD COLUMN "flightFare" JSONB;
