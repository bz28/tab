-- Transfer pairing (PR 6): the account a Venmo row names, and what you decided about pairs (kept apart) and what waits for you (a tie).
ALTER TABLE "labels" ADD COLUMN "apart" jsonb;--> statement-breakpoint
ALTER TABLE "labels" ADD COLUMN "tie" jsonb;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "named_account" text;