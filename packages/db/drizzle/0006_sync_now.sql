-- Sync now on Accounts: when you last asked for a sync of each login, so one ask a minute per login goes through
-- (claimed in one UPDATE, so two taps at once can't both start one). The app's role reads it to make that claim.
ALTER TABLE "plaid_items" ADD COLUMN "sync_requested_at" timestamp with time zone;--> statement-breakpoint
GRANT SELECT (sync_requested_at) ON plaid_items TO tab_app;
