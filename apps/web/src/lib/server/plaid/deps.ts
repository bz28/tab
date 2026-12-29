import "server-only";
import { ownerDb } from "@/lib/server/db";
import { plaidFromEnv } from "./api";
import type { SyncDeps } from "./sync";

/** The real database, Plaid and token key, from env. Routes call this; tests build their own deps with a fake Plaid. */
export function plaidDeps(): SyncDeps {
  const tokenKey = process.env.PLAID_TOKEN_KEY;
  if (!tokenKey) throw new Error("PLAID_TOKEN_KEY is not set");
  return { db: ownerDb(), plaid: plaidFromEnv(), tokenKey };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A request's JSON object body, or {} for anything else (each route checks its own fields). */
export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
