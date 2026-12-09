-- CreateEnum
CREATE TYPE "DiscountKind" AS ENUM ('PERCENT', 'FIXED');

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "discount_kind" "DiscountKind",
ADD COLUMN     "discount_value" INTEGER NOT NULL DEFAULT 0;
