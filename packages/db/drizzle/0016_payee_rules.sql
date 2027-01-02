CREATE TABLE "payee_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"payee_name" text NOT NULL,
	"payee_key" text NOT NULL,
	"payee_via" text,
	"payee_direction" text,
	"account_id" uuid,
	"type" "row_type",
	"sets_category" boolean DEFAULT false NOT NULL,
	"category_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payee_rules_user_id_id" UNIQUE("user_id","id"),
	CONSTRAINT "payee_rules_one_per_payee" UNIQUE NULLS NOT DISTINCT("user_id","payee_via","payee_direction","payee_key","account_id"),
	CONSTRAINT "payee_rules_sets_something" CHECK ("payee_rules"."type" is not null or "payee_rules"."sets_category"),
	CONSTRAINT "payee_rules_no_refund" CHECK ("payee_rules"."type" is null or "payee_rules"."type" <> 'refund'),
	CONSTRAINT "payee_rules_category_only_when_set" CHECK ("payee_rules"."sets_category" or "payee_rules"."category_id" is null),
	CONSTRAINT "payee_rules_person" CHECK (("payee_rules"."payee_via" is null) = ("payee_rules"."payee_direction" is null) and ("payee_rules"."payee_via" is null or "payee_rules"."payee_via" in ('Zelle', 'Venmo')) and ("payee_rules"."payee_direction" is null or "payee_rules"."payee_direction" in ('to', 'from')))
);
--> statement-breakpoint
ALTER TABLE "labels" ADD COLUMN "paired_over" jsonb;--> statement-breakpoint
ALTER TABLE "payee_rules" ADD CONSTRAINT "payee_rules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payee_rules" ADD CONSTRAINT "payee_rules_user_id_account_id_accounts_user_id_id_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."accounts"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payee_rules" ADD CONSTRAINT "payee_rules_user_id_category_id_categories_user_id_id_fk" FOREIGN KEY ("user_id","category_id") REFERENCES "public"."categories"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Walled off per user like every other table (0001_rls.sql): row-level security, one policy, and the app's grants.
ALTER TABLE "payee_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY payee_rules_owner ON payee_rules FOR ALL TO tab_app USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON payee_rules TO tab_app;
