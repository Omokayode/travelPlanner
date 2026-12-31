-- 1.16.0: places from the photo library, which countries' states count
ALTER TABLE "AppSettings" ADD COLUMN "photoPlacesScannedTo" TEXT;
ALTER TABLE "AppSettings" ADD COLUMN "stateCountries" JSONB;

CREATE TABLE "PhotoPlace" (
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "state" TEXT,
    "country" TEXT,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "parkKind" TEXT,
    "days" INTEGER NOT NULL,
    "photos" INTEGER NOT NULL,
    "firstDate" DATE NOT NULL,
    "lastDate" DATE NOT NULL,
    CONSTRAINT "PhotoPlace_pkey" PRIMARY KEY ("key")
);
