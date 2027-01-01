ALTER TABLE "label_events" ADD COLUMN "let_go_words" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "label_events" ADD COLUMN "undid" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Undos written before this column: their "Undid: " moves out of `what` into `undid`, and their words go back to the
-- change's own order (they were stored swapped). A redo (the undo of an undo) already reads as the change itself.
UPDATE "label_events"
SET "undid" = true,
    "what" = substr("what", length('Undid: ') + 1),
    "before_words" = "after_words",
    "after_words" = "before_words"
WHERE "undoes_id" IS NOT NULL AND "what" LIKE 'Undid: %';
