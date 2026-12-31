CREATE TABLE "review_drafts" (
	"user_id" uuid NOT NULL,
	"transaction_id" uuid NOT NULL,
	"row_version" text NOT NULL,
	"drafted_amount_cents" bigint NOT NULL,
	"draft" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_drafts_pkey" PRIMARY KEY("user_id","transaction_id")
);
--> statement-breakpoint
ALTER TABLE "review_drafts" ADD CONSTRAINT "review_drafts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_drafts" ADD CONSTRAINT "review_drafts_user_id_transaction_id_transactions_user_id_id_fk" FOREIGN KEY ("user_id","transaction_id") REFERENCES "public"."transactions"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Walled off per user like every other table (0001_rls.sql): row-level security, one policy, and the app's grants.
ALTER TABLE "review_drafts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY review_drafts_owner ON review_drafts FOR ALL TO tab_app USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON review_drafts TO tab_app;
