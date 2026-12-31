CREATE TABLE "cash_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"paid_on" date NOT NULL,
	"how" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_payments_user_id_id" UNIQUE("user_id","id")
);
--> statement-breakpoint
ALTER TABLE "links" DROP CONSTRAINT "links_one_per_payment_and_share";--> statement-breakpoint
ALTER TABLE "links" ADD COLUMN "cash_payment_id" uuid;--> statement-breakpoint
ALTER TABLE "cash_payments" ADD CONSTRAINT "cash_payments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_payments" ADD CONSTRAINT "cash_payments_user_id_person_id_people_user_id_id_fk" FOREIGN KEY ("user_id","person_id") REFERENCES "public"."people"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_user_id_cash_payment_id_cash_payments_user_id_id_fk" FOREIGN KEY ("user_id","cash_payment_id") REFERENCES "public"."cash_payments"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_one_per_payment_and_share" UNIQUE NULLS NOT DISTINCT("user_id","incoming_transaction_id","cash_payment_id","share_id","starting_balance_id");--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_cash_payment_is_cash" CHECK ("links"."cash_payment_id" is null or "links"."incoming_transaction_id" is null);--> statement-breakpoint
-- Walled off per user like every other table (0001_rls.sql): row-level security, one policy, and the app's grants.
ALTER TABLE "cash_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY cash_payments_owner ON cash_payments FOR ALL TO tab_app USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON cash_payments TO tab_app;
