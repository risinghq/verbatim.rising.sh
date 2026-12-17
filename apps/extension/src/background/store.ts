import { browser } from "wxt/browser";
import type { CaptionLine } from "@verbatim/contract";
import { IDLE_AUDIO, type AudioState } from "../shared/protocol";

/** Keeps buffered capture state available when an MV3 worker restarts. */

const STORAGE_KEY = "verbatim.capture";

export type CaptureRecord = {
  status: "idle" | "starting" | "recording" | "stopping" | "error";
  sessionId: string | null;
  /** Number of lines the site has acknowledged. */
  uploaded: number;
  /** Captured lines the site has not acknowledged, in capture order. */
  buffer: CaptionLine[];
  /** Next line order, persisted so a page reload cannot restart numbering. */
  nextOrder: number;
  error: string | null;
  /** Epoch timestamp shared by transcript and audio. */
  captureStartedAtMs: number | null;
  /** Meet tab captured for this lesson. */
  tabId: number | null;
  audio: AudioState;
};

export const EMPTY_RECORD: CaptureRecord = {
  status: "idle",
  sessionId: null,
  uploaded: 0,
  buffer: [],
  nextOrder: 0,
  error: null,
  captureStartedAtMs: null,
  tabId: null,
  audio: IDLE_AUDIO,
};

export async function loadRecord(): Promise<CaptureRecord> {
  const stored = await browser.storage.session.get(STORAGE_KEY);
  return (stored[STORAGE_KEY] as CaptureRecord | undefined) ?? EMPTY_RECORD;
}

/**
 * Serializes record changes. Each change reads the record after every earlier
 * change has saved, so a caption line buffered during an upload or an audio
 * update is never overwritten by a stale copy.
 */
let writes: Promise<unknown> = Promise.resolve();

/** Applies a change to the latest stored record and returns what was saved. */
export function updateRecord(change: (record: CaptureRecord) => CaptureRecord): Promise<CaptureRecord> {
  const next = writes.then(async () => {
    const record = change(await loadRecord());
    await browser.storage.session.set({ [STORAGE_KEY]: record });
    return record;
  });
  writes = next.catch(() => undefined);
  return next;
}
