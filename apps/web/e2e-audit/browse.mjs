// AUDIT ONLY: sign up with a virtual passkey (mode=signup), or read the screens as the browser shows them (mode=read).
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";

const [mode, base = "http://localhost:3300"] = process.argv.slice(2);
const email = "demo-audit@example.com";
const browser = await chromium.launch();
const statePath = "/tmp/tabaudit-fuzz/browser-state.json";
const credPath = "/tmp/tabaudit-fuzz/passkey.json";
const context = await browser.newContext(mode === "read" ? { storageState: statePath, viewport: { width: 1280, height: 900 } } : { viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await cdp.send("WebAuthn.enable");
const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
  options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
});
if (mode === "signup") {
  await page.goto(`${base}/sign-in`);
  await page.getByRole("button", { name: "New here? Create an account" }).click();
  await page.getByLabel("Name").fill("Demo");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Invite code").fill(process.env.SIGNUP_CODE ?? "");
  await page.getByRole("button", { name: "Continue with passkey" }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 60000 });
  const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  writeFileSync(credPath, JSON.stringify(credentials));
  await context.storageState({ path: statePath });
  console.log("signed up");
} else {
  for (const c of JSON.parse(readFileSync(credPath, "utf8"))) await cdp.send("WebAuthn.addCredential", { authenticatorId, credential: c });
  const out = {};
  const shot = async (name, path) => {
    await page.goto(`${base}${path}`);
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `/tmp/tabaudit-fuzz/shot-${name}.png`, fullPage: true });
    out[name] = (await page.locator("main").innerText().catch(async () => page.locator("body").innerText())).slice(0, 4000);
  };
  for (const [name, path] of JSON.parse(process.argv[4] ?? "[]")) await shot(name, path);
  writeFileSync("/tmp/tabaudit-fuzz/screens.json", JSON.stringify(out, null, 2));
  console.log("read", Object.keys(out).join(","));
}
await browser.close();
