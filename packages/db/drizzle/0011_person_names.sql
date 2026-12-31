CREATE TABLE "person_names" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_names_user_id_name_key" UNIQUE("user_id","name_key")
);
--> statement-breakpoint
ALTER TABLE "person_names" ADD CONSTRAINT "person_names_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_names" ADD CONSTRAINT "person_names_user_id_person_id_people_user_id_id_fk" FOREIGN KEY ("user_id","person_id") REFERENCES "public"."people"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people" DROP COLUMN "aliases";--> statement-breakpoint
-- Walled off per user like every other table (0001_rls.sql): row-level security, one policy, and the app's grants.
ALTER TABLE "person_names" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY person_names_owner ON person_names FOR ALL TO tab_app USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON person_names TO tab_app;
