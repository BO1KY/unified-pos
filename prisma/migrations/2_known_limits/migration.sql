-- Stock policy, archiving, branch receipt numbering, offline PIN switching, shared login throttle.

ALTER TABLE "businesses"
  ADD COLUMN "allow_negative_stock" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "allow_offline_pin_switch" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "branches"
  ADD COLUMN "receipt_seq" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "users"
  ADD COLUMN "pin_verifier" TEXT;

ALTER TABLE "customers"
  ADD COLUMN "is_archived" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "suppliers"
  ADD COLUMN "is_archived" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "receipt_blocks" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "from_seq" INTEGER NOT NULL,
    "to_seq" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipt_blocks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "receipt_blocks_branch_id_from_seq_idx" ON "receipt_blocks"("branch_id", "from_seq");

ALTER TABLE "receipt_blocks" ADD CONSTRAINT "receipt_blocks_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "login_attempts" (
    "key" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "window_start" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "login_attempts_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "login_attempts_window_start_idx" ON "login_attempts"("window_start");
