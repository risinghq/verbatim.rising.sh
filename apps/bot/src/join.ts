import type { Page } from "playwright-core";
import { meet } from "./meet";

/** A host may miss the first knocks, so the bot asks again this many times. */
const KNOCKS = 10;

/** How long one knock waits for the host to admit the bot. */
const KNOCK_MS = 3 * 60_000;

/**
 * Asks to join the call until a host admits the bot. Each knock loads the
 * call again, since a refused knock leaves no button to press. Returns false
 * when every knock went unanswered or was refused.
 */
export async function joinCall(page: Page, url: string, log: (message: string) => void): Promise<boolean> {
  // The selectors in meet.ts match English labels, and Meet takes its
  // language from the account unless the URL names one.
  const english = new URL(url);
  english.searchParams.set("hl", "en");
  for (let knock = 1; knock <= KNOCKS; knock += 1) {
    await page.goto(english.href);
    const withoutDevices = meet.withoutDevices(page);
    const switchHere = meet.switchHere(page);
    await withoutDevices
      .or(meet.join(page))
      .or(switchHere)
      .first()
      .waitFor({ timeout: 60_000 })
      .catch(() => undefined);
    if (await withoutDevices.isVisible()) await withoutDevices.click();
    if (await switchHere.isVisible()) await switchHere.click();
    else await meet.join(page).click({ timeout: 30_000 });
    log(`knock ${knock}`);
    const outcome = await Promise.race([
      meet
        .inCall(page)
        .waitFor({ timeout: KNOCK_MS })
        .then(() => "in" as const),
      meet
        .refused(page)
        .waitFor({ timeout: KNOCK_MS })
        .then(() => "refused" as const),
    ]).catch(() => "unanswered" as const);
    if (outcome === "in") return true;
    log(`knock ${knock} ${outcome}`);
  }
  return false;
}
