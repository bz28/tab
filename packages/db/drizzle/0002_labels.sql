-- Labels saved for real (PR 4): what the write path needs to store every label exactly.
-- Unique keys come before the foreign keys that point at them.
ALTER TABLE "bank_category_mappings" ALTER COLUMN "category_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "labels" ALTER COLUMN "type" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "links" ALTER COLUMN "share_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "merged_into_id" uuid;--> statement-breakpoint
ALTER TABLE "label_events" ADD COLUMN "what" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "label_events" ADD COLUMN "before_words" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "label_events" ADD COLUMN "after_words" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "label_events" ADD COLUMN "undoes_id" uuid;--> statement-breakpoint
ALTER TABLE "labels" ADD COLUMN "split_mode" text;--> statement-breakpoint
ALTER TABLE "labels" ADD COLUMN "refund_of_transaction_id" uuid;--> statement-breakpoint
ALTER TABLE "labels" ADD COLUMN "rest_is_income" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "labels" ADD COLUMN "to_confirm" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "labels" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "labels" ADD COLUMN "loose" jsonb;--> statement-breakpoint
ALTER TABLE "links" ADD COLUMN "starting_balance_id" uuid;--> statement-breakpoint
ALTER TABLE "on_me_marks" ADD COLUMN "amount_cents" bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "shares" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "bank_category" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "authorized_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "label_events" ADD CONSTRAINT "label_events_user_id_id" UNIQUE("user_id","id");--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_one_per_payment_and_share" UNIQUE NULLS NOT DISTINCT("user_id","incoming_transaction_id","share_id","starting_balance_id");--> statement-breakpoint
ALTER TABLE "starting_balances" ADD CONSTRAINT "starting_balances_user_id_id" UNIQUE("user_id","id");--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_merged_into_id_categories_user_id_id_fk" FOREIGN KEY ("user_id","merged_into_id") REFERENCES "public"."categories"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_events" ADD CONSTRAINT "label_events_user_id_undoes_id_label_events_user_id_id_fk" FOREIGN KEY ("user_id","undoes_id") REFERENCES "public"."label_events"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_user_id_refund_of_transaction_id_transactions_user_id_id_fk" FOREIGN KEY ("user_id","refund_of_transaction_id") REFERENCES "public"."transactions"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_user_id_starting_balance_id_starting_balances_user_id_id_fk" FOREIGN KEY ("user_id","starting_balance_id") REFERENCES "public"."starting_balances"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_split_mode" CHECK ("labels"."split_mode" is null or "labels"."split_mode" in ('even', 'custom'));--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_typed_has_mode" CHECK (("labels"."type" is null) = ("labels"."split_mode" is null));--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_one_target" CHECK (("links"."share_id" is null) <> ("links"."starting_balance_id" is null));--> statement-breakpoint
ALTER TABLE "on_me_marks" ADD CONSTRAINT "on_me_marks_amount_positive" CHECK ("on_me_marks"."amount_cents" > 0);