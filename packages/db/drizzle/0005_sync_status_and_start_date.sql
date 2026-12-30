-- First-real-data fixes: how far each login's history pull has got (and the last sync's error code), shown on Accounts;
-- and "before Tab" is worked out from your start date (7 days before you first connected) on every read, so the stored flag goes.
CREATE TYPE "public"."history_status" AS ENUM('pulling', 'recent', 'complete');--> statement-breakpoint
ALTER TABLE "plaid_items" ADD COLUMN "history_status" "history_status" DEFAULT 'pulling' NOT NULL;--> statement-breakpoint
ALTER TABLE "plaid_items" ADD COLUMN "sync_error" text;--> statement-breakpoint
ALTER TABLE "transactions" DROP COLUMN "before_tab";--> statement-breakpoint
-- Logins that already synced have their history (Plaid's next sync says so again either way).
UPDATE "plaid_items" SET "history_status" = 'complete' WHERE "last_synced_at" IS NOT NULL;--> statement-breakpoint
GRANT SELECT (history_status, sync_error) ON plaid_items TO tab_app;
