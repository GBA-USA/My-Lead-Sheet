import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { openSite } from "./chrome.ts";

/** Set SHOTS to a folder to save each sign-in screen at phone size. */
const shots = process.env.SHOTS;
const root = fileURLToPath(new URL("..", import.meta.url));
const WIDTH = 390;
let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

let apiBase = "";
const site = await openSite(root, "check-account", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost" });
apiBase = base;

const js = (value: unknown) => JSON.stringify(value);
const settle = (ms = 250) => new Promise((done) => setTimeout(done, ms));
async function until(expression: string, what: string, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await settle(100)) if (await site.evaluate<boolean>(expression)) return true;
  check(false, `timed out waiting for ${what} at ${await site.evaluate<string>("location.href")}`);
  return false;
}
const step = () => site.evaluate<string>(`document.querySelector(".account-sheet")?.dataset.step ?? ""`);
const atStep = (name: string) => until(`document.querySelector(".account-sheet")?.dataset.step === ${js(name)}`, `the ${name} screen`);
const click = (text: string, scope = "document") =>
  site.evaluate<boolean>(`(() => { const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled); el?.click(); return !!el; })()`);
const sheetButtons = () => site.evaluate<string[]>(`[...document.querySelectorAll(".account-sheet button")].map((b) => b.textContent.trim())`);
async function type(label: string, text: string) {
  await site.evaluate(`[...document.querySelectorAll(".account-sheet label")].find((l) => l.textContent.trim() === ${js(label)}).control.focus()`);
  await site.send("Input.insertText", { text });
}
/** Re-pin (signin-wall-on): the sign-in screen with no ✕ and nothing of the app behind it, a phone with no account where one is required. */
const WALL = `(() => { const sheet = document.querySelector(".account-sheet[data-step]"); return sheet?.dataset.step === "start" && !sheet.querySelector(".account-close") && !document.querySelector(".shell-header"); })()`;
/** Re-pin (signin-wall-on): signed in from the wall the sheet closes itself (after Not now on the nudge) and the app opens; the account screen is then opened from Settings. */
async function accountAfterWall() {
  await until(`(() => { const step = document.querySelector(".account-sheet")?.dataset.step; return step === undefined || step === "nudge" || step === "account"; })()`, "the end of the sign-in from the wall");
  if ((await step()) === "nudge") check(await click("Not now"), "Not now on the nudge");
  await until(`!!document.querySelector(".shell-header [aria-label=Settings]") || document.querySelector(".account-sheet")?.dataset.step === "account"`, "the app or the account screen after sign-in");
  if ((await step()) !== "account") await openSheet("Account");
}
async function openSheet(item: string) {
  await site.evaluate(`document.querySelector(".shell-header [aria-label=Settings]").click()`);
  await until(`!!document.querySelector(".settings")`, "Settings");
  check(await click(item, `document.querySelector(".settings [role=group][aria-label=Account]")`), `Settings offers ${item}`);
  await settle();
}
async function fitsPhone(name: string) {
  const fit = await site.evaluate<{ page: number; left: number; right: number; privacy: string }>(`(() => {
    const sheet = document.querySelector(".account-sheet").getBoundingClientRect();
    return { page: document.documentElement.scrollWidth, left: sheet.left, right: sheet.right, privacy: document.querySelector(".account-sheet a.account-privacy")?.getAttribute("href") ?? "" };
  })()`);
  check(fit.page <= WIDTH && fit.left >= 0 && fit.right <= WIDTH, `${name}: no sideways overflow at ${WIDTH}px (page ${fit.page}, sheet ${Math.round(fit.left)}..${Math.round(fit.right)})`);
  check(fit.privacy === "privacy.html", `${name}: links the privacy page (${fit.privacy || "missing"})`);
  if (shots) writeFileSync(`${shots}/account-${name}.png`, Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
}

try {
  await site.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 844, deviceScaleFactor: 2, mobile: true });
  await site.send("Page.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__errors = []; addEventListener("error", (e) => __errors.push(String(e.message))); addEventListener("unhandledrejection", (e) => __errors.push(String(e.reason)));`,
  });
  await site.send("WebAuthn.enable");
  const { authenticatorId } = await site.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });

  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  // Re-pin (signin-wall-on): a new phone on a Worker that requires an account opens on the sign-in wall, not the library.
  check(await until(WALL, "the sign-in wall on a new phone", 15000), "a new phone opens on the sign-in screen, with no ✕ and nothing of the app behind it");
  await settle(500);
  for (const end = Date.now() + 8000; Date.now() < end && !(await site.evaluate<boolean>(`performance.getEntriesByType("resource").some((e) => new URL(e.name).pathname === "/api/me")`)); await settle(100));
  const early = await site.evaluate<string[]>(`performance.getEntriesByType("resource").map((entry) => entry.name).filter((name) => name.includes("/api/"))`);
  const earlyPaths = early.map((name) => new URL(name).pathname);
  // Re-pin (signin-wall-on): the sign-in sheet is open at launch, so it adds its GET /api/auth/config and its own session read (GET /api/me);
  // as check:ux-preview-entry's flag-off launch, nothing but those two reads goes out before a sign-in.
  check(
    earlyPaths.includes("/api/me") && earlyPaths.every((path) => path === "/api/me" || path === "/api/auth/config"),
    `signed-out use calls only GET /api/me and the open sign-in sheet's GET /api/auth/config (${early.join(", ")})`,
  );
  const printed = (selector: string) => site.evaluate<boolean>(`getComputedStyle(document.querySelector(${js(selector)})).visibility === "visible"`);
  check((await sheetButtons()).includes("Sign in with Face ID or fingerprint"), "Sign in offers Face ID or fingerprint");
  await fitsPhone("sign-in");
  const privacy = await site.evaluate<string>(`fetch(document.querySelector(".account-sheet a.account-privacy").href).then((r) => r.status + " " + r.headers.get("content-type"))`);
  check(/^200 text\/html/.test(privacy), `the sheet's privacy link opens the privacy page (${privacy})`);

  check(await click("New here? Create an account"), "Create an account opens");
  await atStep("create");
  check(!(await click("Sign in with Face ID or fingerprint")), "the passkey button waits for a name");
  await type("Your name (what bandmates see)", "Sam Rivera");
  await fitsPhone("create");
  check(await click("Sign in with Face ID or fingerprint"), "Face ID or fingerprint creates the account");
  await accountAfterWall();
  await atStep("account");
  const { credentials } = await site.send("WebAuthn.getCredentials", { authenticatorId });
  check(credentials.length === 1 && credentials[0].isResidentCredential && credentials[0].rpId === "localhost", "the phone holds one passkey for this site");

  const view = await site.evaluate<{ title: string; handle: string; removeDisabled: boolean }>(`(() => {
    const sheet = document.querySelector(".account-sheet");
    const remove = [...sheet.querySelectorAll(".account-ways button")].find((b) => b.textContent.trim() === "Remove");
    return { title: sheet.querySelector("h2").textContent, handle: sheet.querySelector(".account-handle").textContent, removeDisabled: !!remove?.disabled };
  })()`);
  check(view.title === "Sam Rivera" && view.handle === "@samrivera", `the account shows the name and @handle the server made (${view.title}, ${view.handle})`);
  check(view.removeDisabled, "Remove is off while Face ID or fingerprint is the only way");
  check(await until(`document.querySelector(".account-sheet [role=status]")?.textContent.startsWith("Backed up · ")`, "the Backed up line"), "after sign-in the account sheet says Backed up");
  await fitsPhone("account");

  // Re-pin (signin-wall-on): printing the app is checked once the app shows, after sign-in (the wall has no app to print).
  check(await click("✕", `document.querySelector(".account-sheet .account-top")`), "✕ closes the account sheet");
  await site.evaluate(`document.querySelector(".settings") && document.querySelector(".shell-header [aria-label=Back]").click()`);
  await until(`!!document.querySelector(".shell-title")`, "the app's title");
  await site.send("Emulation.setEmulatedMedia", { media: "print" });
  check(await printed(".shell-title"), "printing the app still prints the page");
  await site.send("Emulation.setEmulatedMedia", { media: "" });
  await openSheet("Account");
  await atStep("account");

  check(await click("Sign out"), "Sign out");
  await atStep("start");
  check(await site.evaluate<boolean>(WALL), "after Sign out the sign-in wall covers the app");
  check(await click("Sign in with Face ID or fingerprint"), "Sign in with the passkey the phone made");
  await accountAfterWall();
  await atStep("account");
  check((await site.evaluate<string>(`document.querySelector(".account-handle").textContent`)) === "@samrivera", "the passkey signs back in to the same account");

  await site.evaluate(`location.hash = "#/songs"`);
  await site.send("Page.reload");
  await until(`!!document.querySelector(".shell-header [aria-label=Settings]")`, "the library after a reload");
  await until(`performance.getEntriesByType("resource").some((entry) => entry.name.endsWith("/api/me"))`, "the account check a signed-in phone makes on load");
  await settle();
  await openSheet("Account");
  await atStep("account");
  check((await site.evaluate<string>(`document.querySelector(".account-handle")?.textContent ?? ""`)) === "@samrivera", "after a reload the session cookie still opens the account");

  const gone = await site.evaluate<number[]>(`Promise.all(["/api/me/backup-codes", "/api/auth/backup-code"].map((path) => fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handle: "samrivera", code: "0000-0000-0000" }) }).then((r) => r.status)))`);
  check(gone.join() === "404,404", `the backup-code routes are gone (404) (${gone.join(", ")})`);
  check(await click("Sign out"), "Sign out again");
  await atStep("start");

  await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await settle();
  // Re-pin (signin-wall-on): signed out where an account is required, the sheet is the wall: Escape leaves it up.
  check(await site.evaluate<boolean>(WALL), "Escape leaves the sign-in wall up, with nothing of the app behind it");

  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: "delete window.PublicKeyCredential;" });
  await site.evaluate(`location.hash = "#/songs"`);
  await site.send("Page.reload");
  // Re-pin (signin-wall-on): signed out, the reload opens on the wall's start screen, not the library.
  await until(WALL, "the sign-in wall without passkeys");
  await atStep("start");
  const noPasskeys = await site.evaluate<string>(`document.querySelector(".account-sheet [role=note]")?.textContent ?? ""`);
  check(noPasskeys.includes("Open Groovist in Safari or Chrome"), `a browser without passkeys says Open in Safari or Chrome (${noPasskeys || "nothing"})`);
  check(!(await sheetButtons()).includes("Sign in with Face ID or fingerprint"), "and offers no Face ID button there");
  await fitsPhone("no-passkeys");

  const errors = await site.evaluate<string[]>("window.__errors");
  check(errors.length === 0, `no page errors (${errors.join("; ")})`);
} finally {
  await site.close();
  await worker.dispose();
}

if (failures) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("check:account passed");
