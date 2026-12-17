import { beforeEach, expect, test, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { CaptionLine } from "@verbatim/contract";
import { loadRecord, updateRecord } from "../src/background/store";

vi.mock("wxt/browser", () => ({ browser: fakeBrowser }));

beforeEach(() => {
  fakeBrowser.reset();
});

function line(text: string): CaptionLine {
  return { text, startMs: 0, endMs: 0, order: 0 };
}

test("changes that overlap all reach the stored record", async () => {
  // A caption line, an upload acknowledgement and an audio update can arrive
  // in the same moment. Each must see the others.
  await Promise.all([
    updateRecord((r) => ({ ...r, buffer: [...r.buffer, line("first")] })),
    updateRecord((r) => ({ ...r, buffer: [...r.buffer, line("second")] })),
    updateRecord((r) => ({ ...r, audio: { ...r.audio, status: "recording" } })),
  ]);

  const record = await loadRecord();
  expect(record.buffer.map((l) => l.text)).toEqual(["first", "second"]);
  expect(record.audio.status).toBe("recording");
});

test("a failed change does not block the ones after it", async () => {
  const failed = updateRecord(() => {
    throw new Error("bad change");
  });
  const saved = updateRecord((r) => ({ ...r, uploaded: 3 }));

  await expect(failed).rejects.toThrow("bad change");
  expect((await saved).uploaded).toBe(3);
});
