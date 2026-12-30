-- 1.11.2: trips from photos use only photos in this Immich album (null = "Captured by Me")
ALTER TABLE "AppSettings" ADD COLUMN "photoAlbum" TEXT;
