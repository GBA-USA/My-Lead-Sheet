// Probe for scripts/app-page.ts returningPhone: re-seed after clear, a page-set mark survives a reload, and a call after the first load fails loudly.
import { fileURLToPath } from "node:url";
import { returningPhone } from "../../../scripts/app-page.ts";
import { openSite } from "../../../scripts/chrome.ts";
import { SEEDED_ID } from "../../../scripts/seeded-keys.ts";

const root = fileURLToPath(new URL("../../..", import.meta.url));
let failed = 0;
const report = (ok: boolean, name: string, detail: string) => {
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
};

const site = await openSite(root, "probe-returning-phone", undefined, process.platform === "win32" ? ["--no-sandbox"] : []);
try {
  const mark = () => site.evaluate<string | null>(`localStorage.getItem("leadSheetsSignedIn")`);
  const ready = async (what: string) => {
    for (const end = Date.now() + 8000; Date.now() < end; await new Promise((done) => setTimeout(done, 100))) {
      if (await site.evaluate<boolean>(`!window.__old && document.readyState === "complete" && location.href.startsWith(${JSON.stringify(site.origin)})`)) return;
    }
    throw new Error(`no new document after ${what}`);
  };
  const reload = async () => {
    await site.evaluate(`window.__old = true`);
    await site.send("Page.reload");
    await ready("reload");
  };

  await returningPhone(site);
  await site.send("Page.navigate", { url: `${site.origin}/#/songs` });
  await ready("the first load");
  report((await mark()) === SEEDED_ID, "seeded on first load", `mark ${JSON.stringify(await mark())}`);
  await site.evaluate(`localStorage.clear()`);
  await reload();
  report((await mark()) === SEEDED_ID, "re-seeded after clear and reload", `mark ${JSON.stringify(await mark())}`);
  await site.evaluate(`localStorage.setItem("leadSheetsSignedIn", "other")`);
  await reload();
  report((await mark()) === "other", "a mark the page set stays after reload", `mark ${JSON.stringify(await mark())}`);

  const late = await returningPhone(site).then(
    () => "no error",
    (error: Error) => error.message,
  );
  report(late === "returningPhone must run before the first load", "call after the first load throws", late);
} catch (error) {
  failed += 1;
  console.log(`FAIL probe: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
} finally {
  await site.close();
}
console.log(failed ? `probe-returning-phone: ${failed} failed` : "probe-returning-phone: all passed");
process.exit(failed ? 1 : 0);
