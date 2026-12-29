import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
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
const PUBLIC_ROUTES = new Map([["auth/[...all]", "Better Auth's endpoints: signing in starts here"]]);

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

  test("I5 signed out, a passkey can't be registered without the invite code", async () => {
    const register = (context?: object) =>
      call("auth/[...all]", "GET", `auth/passkey/generate-register-options${context ? `?context=${encodeURIComponent(JSON.stringify(context))}` : ""}`);
    expect((await register())?.status).toBe(403);
    expect((await register({ name: "Demo", email: "demo@example.com", code: "wrong-code-wrong-code" }))?.status).toBe(403);
  });

  test("I5 passwords and email sign-up are off", async () => {
    const res = await call("auth/[...all]", "POST", "auth/sign-up/email");
    expect([400, 404]).toContain(res?.status);
  });
});

/**
 * Problems with a file's server actions, as the I5 sweep sees them. Actions may
 * live only in a file whose first statement is "use server" (comments before
 * it are fine), and every export there must be `export const x = authedAction(...)`.
 * A "use server" anywhere else (an inline action in a component) is refused, so
 * no action can skip the sign-in check.
 */
export function serverActionProblems(code: string): string[] {
  const directive = /["']use server["']/g;
  // Count directives in code, not in comments (comments may mention "use server").
  const withoutComments = code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  const uses = withoutComments.match(directive)?.length ?? 0;
  if (uses === 0) return [];
  const leading = /^(?:\s+|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/.exec(code)?.[0] ?? "";
  const fileLevel = /^["']use server["']/.test(code.slice(leading.length));
  const problems: string[] = [];
  if (uses > (fileLevel ? 1 : 0)) problems.push('inline "use server" actions aren\'t allowed: put actions in a "use server" file');
  if (fileLevel) {
    const exportsCount = code.match(/^export\s/gm)?.length ?? 0;
    const wrapped = code.match(/^export const \w+ = authedAction\(/gm)?.length ?? 0;
    if (wrapped !== exportsCount) problems.push("every export must be `export const x = authedAction(...)`");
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
    // Inline action in a component file.
    expect(serverActionProblems('export default function Page() {\n  async function save() {\n    "use server";\n  }\n}\n')).toHaveLength(1);
  });
});
