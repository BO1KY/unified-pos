-- Admin-controlled branding and receipt settings.
ALTER TABLE "businesses"
  ADD COLUMN "brand_font" TEXT NOT NULL DEFAULT 'system',
  ADD COLUMN "receipt_font" TEXT NOT NULL DEFAULT 'mono',
  ADD COLUMN "receipt_paper_width" INTEGER NOT NULL DEFAULT 80,
  ADD COLUMN "receipt_auto_print" BOOLEAN NOT NULL DEFAULT false;
