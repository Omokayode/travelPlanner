-- 1.11.1: regional toll rates (Settings) and toll pass ids that Google actually accepts.
ALTER TABLE "AppSettings" ADD COLUMN "tollRates" JSONB;

-- ids saved before 1.11.1 were never valid Google TollPass values (every toll lookup failed)
UPDATE "AppSettings" SET "tollPass" = CASE "tollPass"
  WHEN 'US_IL_I_PASS' THEN 'US_IL_IPASS'
  WHEN 'US_IN_E_ZPASS' THEN 'US_IN_EZPASSIN'
  WHEN 'US_NY_EZPASS' THEN 'US_NY_EZPASSNY'
  WHEN 'US_PA_E_ZPASS' THEN 'US_PA_EZPASSPA'
  WHEN 'US_OH_E_ZPASS' THEN 'US_OH_EZPASSOH'
  WHEN 'US_MA_EZPASS_MA' THEN 'US_MA_EZPASSMA'
  WHEN 'US_TX_TXTAG_TAG' THEN 'US_TX_TXTAG'
  ELSE "tollPass" END
WHERE "tollPass" IS NOT NULL;
