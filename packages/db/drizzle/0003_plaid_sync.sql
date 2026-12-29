ALTER TABLE "plaid_items" ALTER COLUMN "access_token_encrypted" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ALTER COLUMN "amount_cents" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "plaid_items" ADD COLUMN "last_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "plaid_items" ADD COLUMN "disconnected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "needs_attention" text;--> statement-breakpoint
ALTER TABLE "plaid_items" ADD CONSTRAINT "plaid_items_token_until_disconnected" CHECK (("plaid_items"."access_token_encrypted" is null) = ("plaid_items"."disconnected_at" is not null));--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_amount_or_attention" CHECK (("transactions"."amount_cents" is null) = ("transactions"."needs_attention" is not null));GRANT SELECT (last_synced_at, disconnected_at) ON plaid_items TO tab_app;
--> statement-breakpoint
-- The app may read when an item last synced and whether it's disconnected (never the token).
GRANT SELECT (last_synced_at, disconnected_at) ON plaid_items TO tab_app;
--> statement-breakpoint
-- Disconnect and delete its history (F4): every row of the item's accounts and
-- everything on them, then the accounts and the item. The app role can't delete
-- rows (rule 1), so this runs as the owner, but only for the signed-in user's
-- own item (app.user_id, set by withUser); anyone else's id is refused.
CREATE OR REPLACE FUNCTION delete_plaid_item_history(item uuid) RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  me uuid := app_current_user_id();
BEGIN
  IF me IS NULL OR NOT EXISTS (SELECT 1 FROM plaid_items WHERE id = item AND user_id = me) THEN
    RAISE EXCEPTION 'no such item' USING ERRCODE = 'no_data_found';
  END IF;
  CREATE TEMP TABLE gone_rows ON COMMIT DROP AS
    SELECT t.id FROM transactions t JOIN accounts a ON a.user_id = t.user_id AND a.id = t.account_id
    WHERE a.user_id = me AND a.plaid_item_id = item;
  -- Rows whose labels go too: the item's own, and any row elsewhere still marked a refund of one of them
  -- (the app turns those into Income through the write path first; this catches any it couldn't).
  CREATE TEMP TABLE unlabel_rows ON COMMIT DROP AS
    SELECT id FROM gone_rows
    UNION SELECT l.transaction_id FROM labels l WHERE l.user_id = me AND l.refund_of_transaction_id IN (SELECT id FROM gone_rows);
  CREATE TEMP TABLE gone_shares ON COMMIT DROP AS
    SELECT s.id FROM shares s WHERE s.user_id = me AND s.transaction_id IN (SELECT id FROM unlabel_rows);
  DELETE FROM links WHERE user_id = me
    AND (incoming_transaction_id IN (SELECT id FROM gone_rows) OR share_id IN (SELECT id FROM gone_shares));
  DELETE FROM on_me_marks WHERE user_id = me AND share_id IN (SELECT id FROM gone_shares);
  DELETE FROM shares WHERE user_id = me AND id IN (SELECT id FROM gone_shares);
  DELETE FROM labels WHERE user_id = me AND transaction_id IN (SELECT id FROM unlabel_rows);
  DELETE FROM transfer_pairs WHERE user_id = me
    AND (counted_transaction_id IN (SELECT id FROM gone_rows) OR hidden_transaction_id IN (SELECT id FROM gone_rows));
  DELETE FROM label_events WHERE user_id = me AND transaction_id IN (SELECT id FROM gone_rows);
  -- One statement, so versions pointing at each other go together (foreign keys are checked at its end).
  DELETE FROM transactions WHERE user_id = me AND id IN (SELECT id FROM gone_rows);
  DELETE FROM accounts WHERE user_id = me AND plaid_item_id = item;
  DELETE FROM plaid_items WHERE user_id = me AND id = item;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION delete_plaid_item_history(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION delete_plaid_item_history(uuid) TO tab_app;
