import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { buildExtension, connect, launch, routeFakeMeet } from "./extension";
import { users } from "./seed";
import { ORIGIN } from "./site";
import { serve } from "./serve";

/**
 * Manual testing: the seeded site, and a headed Chromium with the extension
 * built against it and connected as a seeded user. The browser opens on the
 * fake call, or on real Meet with --real.
 */
const { values } = parseArgs({
  options: {
    real: { type: "boolean", default: false },
    user: { type: "string", default: users.tutor },
  },
});

// Real Meet needs a Google login, so its profile outlives a run. The fake call starts clean.
const profile = values.real ? resolve(import.meta.dirname, "../.profile") : undefined;

const site = await serve();
try {
  await waitForSite();
  await buildExtension();
  const { context } = await launch({ headless: false, profile });
  if (!values.real) await routeFakeMeet(context);
  await connect(context, values.user);

  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(values.real ? "https://meet.google.com/" : "https://meet.google.com/abc-defg-hij");
  console.log(`
Site:     ${ORIGIN} (signed in as ${values.user})
Call:     ${values.real ? "real Meet. Join a call and turn captions on." : "fake Meet. Type lines, or press Play script."}
Record:   press the Verbatim toolbar button or Alt+Shift+V for captions with audio,
          or the overlay's Start lesson for captions only.
Close the browser to stop.`);
  await new Promise<void>((done) => context.on("close", () => done()));
} finally {
  site.kill();
}

async function waitForSite(): Promise<void> {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(ORIGIN)).ok) return;
    } catch {
      // Not listening yet.
    }
    await Bun.sleep(500);
  }
  throw new Error(`${ORIGIN} did not start`);
}
