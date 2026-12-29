# Sign-in and the server side

Passkey sign-in (Better Auth) and the wrappers every API route and server action go through. A signed-out caller is refused before any handler runs, and signed-in work reaches the database only as that user.

```mermaid
flowchart LR
  B["Browser"] -->|"/api/auth/*"| A["Better Auth<br/>(passkeys, sign-up)"]
  B -->|"/api/…"| W["withAuth / authedAction"]
  W -->|"signed out"| X["401"]
  W -->|"signed in"| U["asUser → withUser"] --> D[("Postgres, RLS")]
  A --> D
```

- `auth.ts` — Better Auth: passkeys only; a new passkey makes an account only after sign-up starts.
- `signup-plugin.ts` — `POST /api/auth/sign-up/start`: checks the invite code (`SIGNUP_CODE`), keeps a 10-minute single-use ticket in a cookie.
- `session.ts` — `withAuth` (API routes), `authedAction` (server actions), `requireUser` (pages).
- `db.ts` — `asUser(userId, fn)`: queries as the signed-in user.
- `labels/` — the one write path for every label, its server actions, and reading with totals ([its README](labels/README.md)).
- `plaid/` — connecting banks and the sync ([its README](plaid/README.md)).

Tests: I5 (`src/app/api/route-sweep.test.ts`, `sign-up.test.ts`), sign-up rules (`signup.test.ts`, `signup-plugin.test.ts`).
