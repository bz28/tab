-- Transfer pairing (PR 6): the account a Venmo row names, and the rows you kept apart (unpaired, or "neither" on a tie). Ties are derived, not stored.
ALTER TABLE "labels" ADD COLUMN "apart" jsonb;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "named_account" text;