-- 1.14.0: trip log (fuel stops, who paid, trip odometer)
ALTER TABLE "Expense" ADD COLUMN "paidBy" TEXT;
ALTER TABLE "Expense" ADD COLUMN "gallons" DECIMAL(8,3);
ALTER TABLE "Expense" ADD COLUMN "pricePerGallon" DECIMAL(6,3);
ALTER TABLE "Expense" ADD COLUMN "odometer" DECIMAL(10,1);
ALTER TABLE "Trip" ADD COLUMN "odometerStart" DECIMAL(10,1);
ALTER TABLE "Trip" ADD COLUMN "odometerEnd" DECIMAL(10,1);
