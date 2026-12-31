import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, test } from "vitest";

/**
 * The test-case audit: every case in docs/test_cases.md has at least one test
 * named with its ID (`test("C3 one payment covers several purchases", …)`, or
 * a CI job named that way, as I4 is), so every line maps to the code that
 * proves it. A case that can't be automated is listed below, with why.
 */

const repo = fileURLToPath(new URL("../../../../", import.meta.url));

/** Cases checked some other way, and why a test can't do it. */
const notAutomated: Record<string, string> = {
  J2: "Plaid's real window is Plaid's own page in an iframe, served from Plaid with sandbox keys that CI doesn't hold; the e2e run uses a local fake Plaid. Its parts are tested: the window is asked for (accounts.spec.ts, J8), the key swap (F2) and the real sandbox sync (live-sandbox.test.ts, locally with keys). Clicked through by hand before each release.",
};

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name.startsWith(".next") || entry.name === ".git") return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.(test|spec)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Every test's title (test, it, describe, with or without a modifier), and every CI job's name. */
function titles(): { title: string; file: string }[] {
  const found: { title: string; file: string }[] = [];
  const testTitle = /\b(?:test|it|describe)(?:\.\w+)*\(\s*(["'`])((?:(?!\1).)*)\1/g;
  // This file's own comment shows the pattern; it names no case.
  const self = fileURLToPath(import.meta.url);
  for (const file of [...files(join(repo, "apps")), ...files(join(repo, "packages"))].filter((f) => f !== self)) {
    for (const match of readFileSync(file, "utf8").matchAll(testTitle)) found.push({ title: match[2] ?? "", file: relative(repo, file) });
  }
  const workflows = join(repo, ".github/workflows");
  for (const name of readdirSync(workflows)) {
    for (const match of readFileSync(join(workflows, name), "utf8").matchAll(/^\s+name: (.+)$/gm)) found.push({ title: match[1] ?? "", file: `.github/workflows/${name}` });
  }
  return found;
}

const cases = [...readFileSync(join(repo, "docs/test_cases.md"), "utf8").matchAll(/^\| ([A-Z]\d+) \|/gm)].map((m) => m[1] ?? "");

describe("every test case is named by a test", () => {
  const all = titles();
  /** A title names a case when it starts with a run of case IDs that includes it ("B1 B4 add a 4th person…"). */
  /** The case IDs a title starts with ("B1 B4 add a 4th person…" names B1 and B4). */
  const idsIn = (title: string) => (/^(?:[A-Z]\d+[ ,]+)+/.exec(title)?.[0] ?? "").split(/[ ,]+/).filter(Boolean);
  const names = (title: string, id: string) => idsIn(title).includes(id);

  test("the cases are read from docs/test_cases.md", () => {
    expect(cases.length).toBeGreaterThan(70);
    expect(new Set(cases).size).toBe(cases.length);
  });

  test.each(cases)("%s has a test named with its ID, or a reason it can't", (id) => {
    const tests = all.filter((t) => names(t.title, id));
    if (notAutomated[id]) expect(tests, `${id} is listed as not automated but has a test: drop it from the list`).toEqual([]);
    else expect(tests.length, `no test is named "${id} …"`).toBeGreaterThan(0);
  });

  test("no screen test is parked as fixme", () => {
    for (const file of files(join(repo, "apps/web/e2e"))) expect(readFileSync(file, "utf8"), relative(repo, file)).not.toMatch(/\.fixme\(/);
  });

  test("every case a test is named with is in docs/test_cases.md", () => {
    const named = all.flatMap((t) => idsIn(t.title).map((id) => ({ id, file: t.file })));
    for (const { id, file } of named) expect(cases, `${file} names ${id}`).toContain(id);
  });

  test("every case listed as not automated is a real case", () => {
    for (const id of Object.keys(notAutomated)) expect(cases).toContain(id);
  });
});
