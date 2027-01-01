ALTER TABLE "transactions" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
-- Rows (rule 1) stay as they came in: besides marking a row superseded, only "removed" may change, and now, once,
-- when the bank drops a row, the moment it did ("removed_at", D15). Set together with "removed", on a bank row only,
-- and never moved or cleared after.
CREATE OR REPLACE FUNCTION transactions_refuse_edits() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE
  next_version transactions%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.superseded_by_id IS NOT NULL THEN
      RAISE EXCEPTION 'a new row is current: mark it superseded only when its next version arrives'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.removed_at IS NOT NULL AND (NOT NEW.removed OR NEW.provider = 'manual') THEN
      RAISE EXCEPTION 'removed_at is when the bank dropped a row: only on a removed bank row'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'removed' - 'superseded_by_id' - 'removed_at') IS DISTINCT FROM (to_jsonb(OLD) - 'removed' - 'superseded_by_id' - 'removed_at') THEN
    RAISE EXCEPTION 'transactions are stored as they came in: only "removed" and "superseded_by_id" may change'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.removed_at IS DISTINCT FROM OLD.removed_at THEN
    IF OLD.removed_at IS NOT NULL OR NEW.removed_at IS NULL OR NOT NEW.removed OR NEW.provider = 'manual' THEN
      RAISE EXCEPTION 'removed_at is set once, when the bank drops a row, and never moves'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.superseded_by_id IS DISTINCT FROM OLD.superseded_by_id THEN
    IF OLD.superseded_by_id IS NOT NULL THEN
      RAISE EXCEPTION 'a superseded row stays superseded by the same version' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO next_version FROM transactions WHERE id = NEW.superseded_by_id;
    IF NOT FOUND
      OR next_version.user_id <> OLD.user_id
      OR next_version.provider <> OLD.provider
      OR next_version.provider_transaction_id <> OLD.provider_transaction_id
      OR next_version.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'a row can only be superseded by its next version (same provider id, version + 1)'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
-- Bank rows dropped before this column: when isn't known, only that it was by now. They read as dropped now, so a
-- pair waiting on one asks 7 days from today, never sooner than it would have.
UPDATE "transactions" SET "removed_at" = now() WHERE "removed" AND "provider" <> 'manual' AND "removed_at" IS NULL;
