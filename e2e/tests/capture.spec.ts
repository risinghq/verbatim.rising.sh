import { expect, test } from "@playwright/test";
import { connect, launch, overlay, pressToolbar, routeFakeMeet } from "../src/extension";
import { users } from "../src/seed";
import { ORIGIN } from "../src/site";

declare const fakeMeet: {
  script: [speaker: string, text: string][];
  playScript(wordMs?: number): Promise<void>;
  setTone(on: boolean): void;
};
// The extension service worker's API, as far as this test reads it.
declare const chrome: { storage: { session: { get(key: string): Promise<Record<string, unknown>> } } };

test("a lesson captured from a Meet call saves its captions and audio", async () => {
  const { context, worker } = await launch({ headless: !process.env.E2E_HEADED });
  try {
    await routeFakeMeet(context);
    await connect(context, users.tutor);

    const call = await context.newPage();
    await call.goto("https://meet.google.com/abc-defg-hij");
    const { button, detail, audio } = overlay(call);
    await expect(button).toHaveText("Start lesson");

    await call.evaluate(() => fakeMeet.setTone(true));
    await pressToolbar(context, worker, call);
    await expect(button).toHaveText("Stop lesson");
    await expect(audio).toHaveText(/^Audio: this call/);

    const script = await call.evaluate(() => fakeMeet.script);
    await call.evaluate(() => fakeMeet.playScript(40));
    // Lines finalized after Stop are dropped, so every line must be saved first.
    await expect(detail).toHaveText(new RegExp(`· ${script.length} saved$`), { timeout: 30_000 });
    const lessonId = await worker.evaluate(async () => {
      const stored = await chrome.storage.session.get("verbatim.capture");
      return (stored["verbatim.capture"] as { sessionId: string }).sessionId;
    });

    await button.click();
    await expect(detail).toHaveText(`Last lesson saved ${script.length} lines.`);
    await expect(audio).toHaveText(/^Audio saved/, { timeout: 30_000 });

    const site = await context.newPage();
    await site.goto(`${ORIGIN}/lessons/${lessonId}`);
    for (const [, text] of script) await expect(site.getByText(text)).toBeVisible();
    await expect(site.getByTitle("Play this line").first()).toBeEnabled();

    const recording = await site.request.get(`${ORIGIN}/api/lessons/${lessonId}/audio`);
    expect(recording.ok()).toBe(true);
    expect(recording.headers()["content-type"]).toContain("audio/webm");
    expect((await recording.body()).byteLength).toBeGreaterThan(1000);
  } finally {
    await context.close();
  }
});
