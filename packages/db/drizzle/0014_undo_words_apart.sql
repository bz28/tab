ALTER TABLE "label_events" ADD COLUMN "let_go_words" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "label_events" ADD COLUMN "undid" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Undos and redos written before these columns, worked out from the history's own links (undoes_id), never from
-- their words: each one reads as the change at the start of its chain (its what and words, in that change's order),
-- is an undo when it's an odd number of steps from it, and what it let go of is what its words had after the words
-- of the entry it undid (the old undo wrote exactly those, then ", X came loose").
WITH RECURSIVE "chain" AS (
  SELECT "id", "id" AS "root", 0 AS "depth" FROM "label_events" WHERE "undoes_id" IS NULL
  UNION ALL
  SELECT "e"."id", "c"."root", "c"."depth" + 1 FROM "label_events" "e" JOIN "chain" "c" ON "e"."undoes_id" = "c"."id"
), "moved" AS (
  SELECT
    "e"."id",
    "r"."what",
    "r"."before_words",
    "r"."after_words",
    "c"."depth" % 2 = 1 AS "undid",
    CASE
      WHEN starts_with("e"."after_words", "u"."before_words") THEN regexp_replace(substr("e"."after_words", length("u"."before_words") + 1), '^, ', '')
      ELSE ''
    END AS "let_go_words"
  FROM "chain" "c"
  JOIN "label_events" "e" ON "e"."id" = "c"."id"
  JOIN "label_events" "u" ON "u"."id" = "e"."undoes_id"
  JOIN "label_events" "r" ON "r"."id" = "c"."root"
)
UPDATE "label_events" SET
  "what" = "moved"."what",
  "before_words" = "moved"."before_words",
  "after_words" = "moved"."after_words",
  "undid" = "moved"."undid",
  "let_go_words" = "moved"."let_go_words"
FROM "moved"
WHERE "label_events"."id" = "moved"."id";
