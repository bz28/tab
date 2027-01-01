ALTER TABLE "labels" ADD COLUMN "landed_kept" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "labels" ADD COLUMN "landed_category_id" uuid;--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_user_id_landed_category_id_categories_user_id_id_fk" FOREIGN KEY ("user_id","landed_category_id") REFERENCES "public"."categories"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_landed_kept" CHECK ("labels"."landed_kept" or "labels"."landed_category_id" is null);