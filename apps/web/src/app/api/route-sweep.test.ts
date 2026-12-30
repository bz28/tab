import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, test } from "vitest";

/**
 * I5: every API route refuses a signed-out caller. The sweep finds every
 * route file under app/api, so a new route is covered the moment it exists.
 */

const srcDir = fileURLToPath(new URL("../..", import.meta.url));
const apiDir = join(srcDir, "app", "api");
const ORIGIN = "http://localhost:3000";
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** Routes that must answer signed out, and why. Each one gets its own checks below. */
const PUBLIC_ROUTES = new Map([
  ["auth/[...all]", "Better Auth's endpoints: signing in starts here"],
  ["plaid/webhook", "Plaid's pings: Plaid's signature is the wall (F3)"],
  ["plaid/daily-sync", "the scheduler's daily sync: CRON_SECRET is the wall"],
]);

const routeFiles = readdirSync(apiDir, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(`${sep}route.ts`) || f === "route.ts")
  .map((f) => relative(apiDir, join(apiDir, f)).split(sep).slice(0, -1).join("/"));

type Handler = (req: Request, ctx: { params: Promise<Record<string, string | string[]>> }) => Promise<Response> | Response;

async function call(route: string, method: string, path?: string, body: unknown = {}) {
  const mod = (await import(/* @vite-ignore */ join(apiDir, route, "route.ts"))) as Record<string, Handler | undefined>;
  const handler = mod[method];
  if (!handler) return undefined;
  const url = `${ORIGIN}/api/${path ?? route.replace(/\[\.\.\.(\w+)\]/g, "x").replace(/\[(\w+)\]/g, "x")}`;
  const init: RequestInit = { method, headers: { origin: ORIGIN, "content-type": "application/json" } };
  if (method !== "GET") init.body = JSON.stringify(body);
  return handler(new Request(url, init), { params: Promise.resolve({}) });
}

describe("I5 call every API route signed out", () => {
  test("the sweep finds the routes", () => {
    expect(routeFiles).toContain("me");
    expect(routeFiles).toContain("auth/[...all]");
    for (const route of PUBLIC_ROUTES.keys()) expect(routeFiles).toContain(route);
  });

  for (const route of routeFiles.filter((r) => !PUBLIC_ROUTES.has(r))) {
    test(`I5 /api/${route} refuses every method signed out`, async () => {
      let methods = 0;
      for (const method of METHODS) {
        const res = await call(route, method);
        if (!res) continue;
        methods++;
        expect(res.status, `${method} /api/${route}`).toBe(401);
        expect(await res.json()).toEqual({ error: "Sign in first" });
      }
      expect(methods, `/api/${route} exports no handler`).toBeGreaterThan(0);
    });
  }

  test("I5 Better Auth refuses its signed-in-only endpoints signed out", async () => {
    const route = "auth/[...all]";
    for (const [method, path, body] of [
      ["GET", "auth/passkey/list-user-passkeys"],
      ["POST", "auth/passkey/delete-passkey", { id: "x" }],
      ["POST", "auth/passkey/update-passkey", { id: "x", name: "x" }],
      ["GET", "auth/list-sessions"],
      ["POST", "auth/revoke-sessions"],
      ["POST", "auth/update-user", { name: "x" }],
      ["POST", "auth/delete-user"],
    ] as const) {
      const res = await call(route, method, path, body);
      expect(res?.status, `${method} /api/${path}`).toBe(401);
    }
    const session = await call(route, "GET", "auth/get-session");
    expect(session?.status).toBe(200);
    expect(await session?.json()).toBeNull();
  });

  test("I5 signed out, a passkey can't be registered without starting sign-up with the invite code", async () => {
    const res = await call("auth/[...all]", "GET", "auth/passkey/generate-register-options");
    expect(res?.status).toBe(403);
    const wrong = await call("auth/[...all]", "POST", "auth/sign-up/start", { name: "Demo", email: "demo@example.com", code: "wrong-code-wrong-code" });
    expect(wrong?.status).toBe(403);
    expect(wrong?.headers.get("set-cookie")).toBeNull();
  });

  test("F3 I5 an unsigned or badly signed Plaid ping is refused", async () => {
    const ping = { webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: "fake-item-1" };
    expect((await call("plaid/webhook", "POST", undefined, ping))?.status).toBe(401);
    for (const method of ["GET", "PUT", "PATCH", "DELETE"]) expect(await call("plaid/webhook", method)).toBeUndefined();
  });

  test("I5 the daily sync refuses a caller without the scheduler's secret", async () => {
    // GET is Vercel Cron's call; POST is any other scheduler's (route.test.ts beside it checks the right secret).
    for (const method of ["GET", "POST"] as const) {
      expect((await call("plaid/daily-sync", method))?.status).toBe(401);
      const mod = (await import(/* @vite-ignore */ join(apiDir, "plaid/daily-sync", "route.ts"))) as Record<string, (req: Request) => Promise<Response>>;
      const wrong = new Request(`${ORIGIN}/api/plaid/daily-sync`, { method, headers: { authorization: "Bearer not-the-secret" } });
      expect((await mod[method]!(wrong)).status).toBe(401);
    }
    for (const method of ["PUT", "PATCH", "DELETE"]) expect(await call("plaid/daily-sync", method)).toBeUndefined();
  });

  test("I5 passwords and email sign-up are off", async () => {
    const res = await call("auth/[...all]", "POST", "auth/sign-up/email");
    expect([400, 404]).toContain(res?.status);
  });
});

/**
 * Problems with a file's server actions, as the I5 sweep sees them. The file is
 * parsed (not pattern-matched), so formatting can't hide an action. Actions may
 * live only in a file whose directive prologue says "use server", and every
 * export there must be exactly `export const x = authedAction(...)`, one per
 * statement. A "use server" anywhere else (an inline action) is refused.
 */
export function serverActionProblems(code: string): string[] {
  const file = ts.createSourceFile("file.tsx", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const problems: string[] = [];
  const isUseServer = (node: ts.Node) => ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression) && node.expression.text === "use server";

  let fileLevel = false;
  for (const statement of file.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break; // end of the prologue
    if (isUseServer(statement)) fileLevel = true;
  }

  const visit = (node: ts.Node) => {
    if (isUseServer(node) && node.parent !== file) problems.push('inline "use server" actions aren\'t allowed: put actions in a "use server" file');
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (!fileLevel) return problems;

  const wrapped = (statement: ts.Statement) => {
    if (!ts.isVariableStatement(statement) || statement.declarationList.declarations.length !== 1) return false;
    const init = statement.declarationList.declarations[0]?.initializer;
    return !!init && ts.isCallExpression(init) && ts.isIdentifier(init.expression) && init.expression.text === "authedAction";
  };
  for (const statement of file.statements) {
    const exported =
      ts.isExportDeclaration(statement) ||
      ts.isExportAssignment(statement) ||
      (ts.canHaveModifiers(statement) && !!ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
    if (exported && !wrapped(statement)) {
      problems.push(`every export must be \`export const x = authedAction(...)\`: ${statement.getText(file).slice(0, 60)}`);
    }
  }
  return problems;
}

describe("I5 every server action requires a signed-in user", () => {
  const files = readdirSync(srcDir, { recursive: true, encoding: "utf8" }).filter(
    (f) => /\.tsx?$/.test(f) && !f.includes("node_modules") && !f.endsWith("route-sweep.test.ts"),
  );

  test("I5 every server action in the app is wrapped in authedAction", () => {
    for (const f of files) {
      expect(serverActionProblems(readFileSync(join(srcDir, f), "utf8")), f).toEqual([]);
    }
  });

  test("I5 the sweep catches unwrapped actions however they're written", () => {
    const ok = '"use server";\nimport { authedAction } from "x";\nexport const save = authedAction(async (user) => user.id);\n';
    expect(serverActionProblems(ok)).toEqual([]);
    expect(serverActionProblems(`/** Label actions. */\n// more\n${ok}`)).toEqual([]);
    expect(serverActionProblems("const x = 1;\n")).toEqual([]);
    // Unwrapped, with and without a comment before the directive.
    expect(serverActionProblems('"use server";\nexport async function save() {}\n')).toHaveLength(1);
    expect(serverActionProblems("/** Label actions. */\n'use server';\nexport async function save() {}\n")).toHaveLength(1);
    // A comment that mentions it is not an action.
    expect(serverActionProblems('/** Wrap every "use server" export. */\nexport function f() {}\n')).toEqual([]);
    // However it's formatted: indented, on the directive's line, a second declarator, re-exported.
    expect(serverActionProblems('"use server";\n  export async function save() {}\n')).toHaveLength(1);
    expect(serverActionProblems('"use server"; export async function save() {}')).toHaveLength(1);
    expect(serverActionProblems('"use server";\nexport const save = authedAction(async (u) => u.id),\n  wipe = async () => {};\n')).toHaveLength(1);
    expect(serverActionProblems('"use server";\nasync function wipe() {}\nexport { wipe };\nexport default wipe;\n')).toHaveLength(2);
    expect(serverActionProblems("'use strict';\n'use server';\nexport async function save() {}\n")).toHaveLength(1);
    // Inline action in a component file.
    expect(serverActionProblems('export default function Page() {\n  async function save() {\n    "use server";\n  }\n}\n')).toHaveLength(1);
  });
});
