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

  test("I5 signed out, a passkey can't be registered without a valid new-account form", async () => {
    const res = await call("auth/[...all]", "GET", "auth/passkey/generate-register-options");
    expect(res?.status).toBe(400);
  });

  test("I5 passwords and email sign-up are off", async () => {
    const res = await call("auth/[...all]", "POST", "auth/sign-up/email");
    expect([400, 404]).toContain(res?.status);
  });
});

describe("I5 every server action requires a signed-in user", () => {
  const files = readdirSync(srcDir, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !f.includes("node_modules"));
  const actionFiles = files.filter((f) => /^\s*["']use server["']/.test(readFileSync(join(srcDir, f), "utf8")));

  test("each export of a \"use server\" file is wrapped in authedAction", () => {
    for (const f of actionFiles) {
      const code = readFileSync(join(srcDir, f), "utf8");
      const exportsCount = code.match(/^export\s/gm)?.length ?? 0;
      const wrapped = code.match(/^export const \w+ = authedAction\(/gm)?.length ?? 0;
      expect(wrapped, `${f}: every export must be \`export const x = authedAction(...)\``).toBe(exportsCount);
    }
  });
});
