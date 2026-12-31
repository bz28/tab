-- One model of a login's state (docs/decisions/2026-12-30_login_state.md): what's wrong is the code the last sync stopped on
-- (sync_error, with when: sync_error_at), so "needs you to sign in again" is ITEM_LOGIN_REQUIRED there, and the old
-- status column goes; syncing_since says a sync is running. A state stays until a later sync works.
ALTER TABLE "plaid_items" ADD COLUMN "sync_error_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "plaid_items" ADD COLUMN "syncing_since" timestamp with time zone;--> statement-breakpoint
-- A login waiting on a sign-in keeps waiting; an error kept before this has no time, so it's dated now.
UPDATE "plaid_items" SET "sync_error" = 'ITEM_LOGIN_REQUIRED' WHERE "status" = 'login_required' AND "disconnected_at" IS NULL;--> statement-breakpoint
UPDATE "plaid_items" SET "sync_error" = NULL WHERE "disconnected_at" IS NOT NULL;--> statement-breakpoint
UPDATE "plaid_items" SET "sync_error_at" = now() WHERE "sync_error" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "plaid_items" ADD CONSTRAINT "plaid_items_sync_error_has_time" CHECK (("plaid_items"."sync_error" is null) = ("plaid_items"."sync_error_at" is null));--> statement-breakpoint
ALTER TABLE "plaid_items" DROP COLUMN "status";--> statement-breakpoint
DROP TYPE "public"."plaid_item_status";--> statement-breakpoint
GRANT SELECT (sync_error_at, syncing_since) ON plaid_items TO tab_app;--> statement-breakpoint
-- A revoke at Plaid still owed (Disconnect while Plaid couldn't be reached): the token waits here for the daily sync's retry.
-- Owner only: row-level security on and no grant to tab_app, so the app role can't read or write it at all.
CREATE TABLE "plaid_revokes_owed" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid,
	"access_token_encrypted" text NOT NULL,
	"last_error" text NOT NULL,
	"last_tried_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "plaid_revokes_owed" ENABLE ROW LEVEL SECURITY;
