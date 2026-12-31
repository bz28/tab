-- Rows you add yourself (provider "manual"): on no account, never pending, and current by `removed` alone
-- (docs/decisions/2026-12-31_rows_you_add.md). The trigger from 0001 already keeps what you entered unedited.
ALTER TABLE "transactions" ALTER COLUMN "account_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_manual_has_no_account" CHECK (("transactions"."provider" = 'manual') = ("transactions"."account_id" is null));--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_manual_never_pending_or_superseded" CHECK ("transactions"."provider" <> 'manual' or (not "transactions"."pending" and "transactions"."superseded_by_id" is null));