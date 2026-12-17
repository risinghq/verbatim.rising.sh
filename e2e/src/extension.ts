import { resolve } from "node:path";
import { type BrowserContext, type Page, type Worker, chromium } from "@playwright/test";
import { EXTENSION, ORIGIN, run, sessionCookie } from "./site";

/** `wxt build --mode e2e` writes here, apart from the developer's own build. */
export const EXTENSION_BUILD = resolve(EXTENSION, ".output/chrome-mv3-e2e");

const FAKE_MEET = resolve(import.meta.dirname, "../fixtures/meet.html");

/** Builds the extension against the e2e site. Any mode but store and site allows localhost. */
export async function buildExtension(): Promise<void> {
  await run("bunx", ["wxt", "build", "--mode", "e2e"], {
    cwd: EXTENSION,
    env: { ...process.env, WXT_WEB_ORIGIN: ORIGIN },
  });
}

export type Browser = { context: BrowserContext; worker: Worker };

/**
 * Starts Chromium with the built extension. An empty profile is a fresh
 * browser; a named one keeps logins between runs, which real Meet needs.
 */
export async function launch(options: { headless: boolean; profile?: string }): Promise<Browser> {
  const context = await chromium.launchPersistentContext(options.profile ?? "", {
    channel: "chromium",
    headless: options.headless,
    viewport: null,
    args: [
      `--disable-extensions-except=${EXTENSION_BUILD}`,
      `--load-extension=${EXTENSION_BUILD}`,
      // Lets CDP press the toolbar button. Playwright already talks over a pipe.
      "--enable-unsafe-extension-debugging",
      // The fake call's tone starts without a click. The media-stream fake
      // flags stay off: their approver knows only fake devices, so it
      // rejects tab capture as NO_HARDWARE.
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  return { context, worker };
}

/** Serves the fake call page for every meet.google.com URL. */
export async function routeFakeMeet(context: BrowserContext): Promise<void> {
  await context.route("https://meet.google.com/**", (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({ path: FAKE_MEET, contentType: "text/html" })
      : route.abort(),
  );
}

/**
 * Signs in as a seeded user and links the extension through the connect page,
 * the same page the overlay's "Connect account" opens.
 */
export async function connect(context: BrowserContext, userId: string): Promise<void> {
  await context.addCookies([await sessionCookie(userId)]);
  const page = await context.newPage();
  // The extension closes a connect tab it opened itself. This one it did not, so it stays.
  await page.goto(`${ORIGIN}/connect`);
  await page.getByText(/Connected \(extension/).waitFor();
  await page.close();
}

/**
 * Presses the extension's toolbar button for a tab. Only that gesture, or its
 * shortcut, grants tab capture, and Playwright cannot click browser chrome.
 */
export async function pressToolbar(context: BrowserContext, worker: Worker, page: Page): Promise<void> {
  const browser = context.browser();
  if (browser === null) throw new Error("No browser handle for the persistent context");
  const cdp = await browser.newBrowserCDPSession();
  try {
    // The action takes a tab target, which only the browser session lists.
    const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
    const tabs = targetInfos.filter((target) => target.url === page.url());
    if (tabs.length !== 1) throw new Error(`Expected one tab at ${page.url()}, found ${tabs.length}`);
    const id = new URL(worker.url()).host;
    await cdp.send("Extensions.triggerAction" as never, { id, targetId: tabs[0]!.targetId } as never);
  } finally {
    await cdp.detach();
  }
}

/** The overlay's main button, inside its shadow root. Playwright's locators pierce open shadow roots. */
export function overlay(page: Page) {
  const root = page.locator("#verbatim-capture-root");
  return {
    root,
    button: root.locator("button:not(.link)"),
    detail: root.locator(".detail"),
    audio: root.locator(".audio"),
  };
}
