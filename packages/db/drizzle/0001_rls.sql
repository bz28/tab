-- Row-level security: a signed-in user can only read and write their own rows,
-- enforced by Postgres, not only by app code.
--
-- How it works: everything done for a user runs in a transaction that does
-- `SET LOCAL ROLE tab_app` and sets `app.user_id` to that user
-- (packages/db/src/client.ts, withUser). tab_app is not a superuser and doesn't
-- own the tables, so every policy below applies to it. With no user set,
-- app_current_user_id() is null and every policy matches nothing.
--
-- The table owner is not limited by these policies (RLS is not FORCEd): it runs
-- migrations, Better Auth, and the sync job's cross-user work (listing Plaid
-- items, reading a token). That is why the web app uses the owner connection
-- only inside Better Auth, and nowhere else.

CREATE OR REPLACE FUNCTION app_current_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint
-- Roles are shared by every database on the server, so another database's
-- migration may have made it already (tests migrate several at once).
DO $$
BEGIN
  CREATE ROLE tab_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
EXCEPTION
  WHEN duplicate_object OR unique_violation THEN NULL;
END
$$;
--> statement-breakpoint
-- The login that owns the tables may switch to tab_app (SET LOCAL ROLE).
GRANT tab_app TO CURRENT_USER;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO tab_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_current_user_id() TO tab_app;
--> statement-breakpoint

-- users: the app sees only its own row, and never writes it (Better Auth does,
-- as the owner).
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY users_self ON users FOR SELECT TO tab_app USING (id = app_current_user_id());
--> statement-breakpoint
GRANT SELECT (id, name, email, image, created_at) ON users TO tab_app;
--> statement-breakpoint
-- sessions, auth_accounts, verifications, passkeys: no grants to tab_app at all.

-- Every user-owned data table: RLS on, one policy tying every row to app.user_id.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'plaid_items', 'accounts', 'transactions', 'categories', 'bank_category_mappings',
    'labels', 'people', 'starting_balances', 'shares', 'links', 'on_me_marks',
    'transfer_pairs', 'label_events'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL TO tab_app USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id())',
      t || '_owner', t
    );
  END LOOP;
END
$$;
--> statement-breakpoint

-- Labels, people, categories and the rest: full read and write.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  accounts, categories, bank_category_mappings, labels, people, starting_balances,
  shares, links, on_me_marks, transfer_pairs
  TO tab_app;
--> statement-breakpoint
-- Rows (rule 1): stored as they came in. No delete; the trigger below refuses
-- every update except marking a row removed.
GRANT SELECT, INSERT, UPDATE ON transactions TO tab_app;
--> statement-breakpoint
-- History is append-only.
GRANT SELECT, INSERT ON label_events TO tab_app;
--> statement-breakpoint
-- Plaid items: the app can store a new (encrypted) access token, but can't read
-- one back. Only the sync job (PR 5), as the owner, reads it.
GRANT INSERT, UPDATE, DELETE ON plaid_items TO tab_app;
--> statement-breakpoint
GRANT SELECT (id, user_id, plaid_item_id, institution_id, institution_name, sync_cursor, status, connected_at, created_at)
  ON plaid_items TO tab_app;
--> statement-breakpoint

-- Rows are versioned and append-only. A provider's modification is a new row
-- (same provider id, version + 1), which arrives current; the old row may only be marked superseded,
-- once, pointing at exactly that next version. Besides that, only "removed"
-- may change.
CREATE OR REPLACE FUNCTION transactions_refuse_edits() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE
  next_version transactions%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.superseded_by_id IS NOT NULL THEN
      RAISE EXCEPTION 'a new row is current: mark it superseded only when its next version arrives'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'removed' - 'superseded_by_id') IS DISTINCT FROM (to_jsonb(OLD) - 'removed' - 'superseded_by_id') THEN
    RAISE EXCEPTION 'transactions are stored as they came in: only "removed" and "superseded_by_id" may change'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.superseded_by_id IS DISTINCT FROM OLD.superseded_by_id THEN
    IF OLD.superseded_by_id IS NOT NULL THEN
      RAISE EXCEPTION 'a superseded row stays superseded by the same version' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO next_version FROM transactions WHERE id = NEW.superseded_by_id;
    IF NOT FOUND
      OR next_version.user_id <> OLD.user_id
      OR next_version.provider <> OLD.provider
      OR next_version.provider_transaction_id <> OLD.provider_transaction_id
      OR next_version.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'a row can only be superseded by its next version (same provider id, version + 1)'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER transactions_refuse_edits BEFORE INSERT OR UPDATE ON transactions
  FOR EACH ROW EXECUTE FUNCTION transactions_refuse_edits();
