import type { CaptionLine } from "@verbatim/contract";

/** How long a row's text stays still before its finished sentences are emitted. */
const SETTLE_MS = 1500;

const POLL_INTERVAL_MS = 1000;

/**
 * Drop an unchanged row that Meet tears down and re-adds within this window.
 */
const DEDUPE_WINDOW_MS = 10_000;

const ROW_CLASS = "nMcdL";
const SPEAKER_CLASS = "NWpY1d";
const TEXT_CLASSES = ["ygicle", "VbkSUe"];

/**
 * Match known caption terms across locales. Use structure when Meet exposes no
 * matching label.
 */
const CAPTION_LABEL_HINTS = [
  "caption",
  "subtitle",
  "subtítulo",
  "subtitulo",
  "legenda",
  "sous-titre",
  "untertitel",
];

type Draft = {
  speaker: string | undefined;
  text: string;
  words: string[];
  /** When each word of `words` first appeared in its current form. */
  seenMs: number[];
  lastChangedMs: number;
  /**
   * Words already emitted for this row, or on screen when the lesson started.
   * Words Meet adds afterwards become later lines.
   */
  emitted: string[];
};

type CaptionCaptureOptions = {
  onLine: (line: CaptionLine) => void;
};

/** Reads Meet's live caption panel and emits rows after their text settles. */
export class CaptionCapture {
  private readonly onLine: (line: CaptionLine) => void;

  private observer: MutationObserver | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private region: Element | null = null;
  private startedAtMs = 0;
  private order = 0;
  private drafts = new Map<Element, Draft>();
  private recent: Array<{ key: string; atMs: number }> = [];

  constructor(options: CaptionCaptureOptions) {
    this.onLine = options.onLine;
  }

  /** @param startedAtMs Epoch timestamp shared by transcript and audio. */
  start(startedAtMs?: number): void {
    if (this.observer !== null) return;
    this.startedAtMs = startedAtMs ?? Date.now();
    this.order = 0;
    this.drafts.clear();
    this.recent = [];

    // Observe the document so remounting the captions panel does not stop capture.
    const target = document.documentElement;
    this.observer = new MutationObserver(() => this.scan());
    this.observer.observe(target, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    // Polling lets settled rows finalize after the DOM goes quiet.
    this.pollTimer = setInterval(() => this.scan(), POLL_INTERVAL_MS);

    // Meet keeps rows spoken before the lesson on screen. They have no audio
    // behind them, so only words added after the start are lesson lines.
    this.region = this.findCaptionsRegion();
    for (const row of this.region === null ? [] : findRows(this.region)) {
      const text = extractText(row);
      if (text === "") continue;
      const draft = newDraft(extractSpeaker(row), text, Date.now());
      draft.emitted = draft.words;
      this.drafts.set(row, draft);
    }
  }

  /** Stops observation and emits remaining drafts. */
  stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    for (const draft of this.drafts.values()) {
      this.emit(draft, true);
    }
    this.drafts.clear();
  }

  /** True once a captions region has been located at least once. */
  get captionsFound(): boolean {
    return this.region !== null;
  }

  scan(): void {
    const now = Date.now();
    const region = this.findCaptionsRegion();
    this.region = region;

    this.recent = this.recent.filter((e) => now - e.atMs < DEDUPE_WINDOW_MS);

    const rows = region === null ? [] : findRows(region);
    const live = new Set(rows);

    // A row Meet removes is a finished turn.
    for (const [row, draft] of this.drafts) {
      if (live.has(row)) continue;
      this.emit(draft, true);
      this.drafts.delete(row);
    }

    for (const row of rows) {
      const speaker = extractSpeaker(row);
      const text = extractText(row);
      if (text === "") continue;

      const draft = this.drafts.get(row);
      if (draft !== undefined && speaker === draft.speaker) {
        if (text !== draft.text) revise(draft, text, now);
        continue;
      }

      // A new turn, in a new row or a row Meet recycled for another speaker,
      // means every earlier turn is over. Closing them now keeps lines in the
      // order they were spoken.
      for (const open of this.drafts.values()) {
        this.emit(open, true);
      }
      this.drafts.set(row, newDraft(speaker, text, now));
    }

    for (const draft of this.drafts.values()) {
      if (now - draft.lastChangedMs >= SETTLE_MS) {
        this.emit(draft, false);
      }
    }
  }

  /**
   * Emits the words of a draft that have not been emitted yet. While its row is
   * live, the last sentence stays back: Meet rewrites it after a pause ("this."
   * became "this is." and then "this investigar"), and an emitted line cannot
   * be taken back.
   */
  private emit(draft: Draft, final: boolean): void {
    const from = sharedPrefix(draft.emitted, draft.words);
    const to = final ? draft.words.length : lastSentenceEnd(draft.words);
    if (to <= from) return;

    const text = draft.words.slice(from, to).join(" ");
    draft.emitted = draft.words.slice(0, to);
    const key = `${draft.speaker ?? ""}\0${text}`;
    if (this.recent.some((e) => e.key === key)) return;
    this.recent.push({ key, atMs: Date.now() });

    // The line ends when the next word appeared, or at the row's last change.
    const endMs = to < draft.words.length ? draft.seenMs[to]! : draft.lastChangedMs;
    const line: CaptionLine = {
      text,
      startMs: Math.max(0, draft.seenMs[from]! - this.startedAtMs),
      endMs: Math.max(0, endMs - this.startedAtMs),
      order: this.order++,
    };
    if (draft.speaker !== undefined) {
      line.speakerLabel = draft.speaker;
    }
    this.onLine(line);
  }

  private findCaptionsRegion(): Element | null {
    const scope: ParentNode = document;

    // Prefer the ARIA region when Meet marks it as a caption panel.
    for (const region of scope.querySelectorAll('[role="region"]')) {
      const label = region.getAttribute("aria-label")?.toLowerCase() ?? "";
      if (CAPTION_LABEL_HINTS.some((hint) => label.includes(hint))) {
        return region;
      }
    }

    // Otherwise find a known row and use its region or parent container.
    const row = scope.querySelector(`.${ROW_CLASS}`);
    if (row !== null) {
      return row.closest('[role="region"]') ?? row.parentElement;
    }
    return null;
  }
}

function newDraft(speaker: string | undefined, text: string, now: number): Draft {
  const words = splitWords(text);
  return { speaker, text, words, seenMs: words.map(() => now), lastChangedMs: now, emitted: [] };
}

/** Takes Meet's new text for a row. Words it kept keep the time they appeared. */
function revise(draft: Draft, text: string, now: number): void {
  const words = splitWords(text);
  const kept = sharedPrefix(draft.words, words);
  draft.seenMs = [...draft.seenMs.slice(0, kept), ...words.slice(kept).map(() => now)];
  draft.words = words;
  draft.text = text;
  draft.lastChangedMs = now;
}

function splitWords(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/**
 * Counts the leading words two texts share. Meet revises punctuation and case
 * as it listens ("Entonces?" becomes "Entonces qué documentos?"), so words are
 * compared without either.
 */
function sharedPrefix(a: string[], b: string[]): number {
  let same = 0;
  while (same < a.length && same < b.length && comparable(a[same]!) === comparable(b[same]!)) {
    same++;
  }
  return same;
}

function comparable(word: string): string {
  return word.replace(/\p{P}/gu, "").toLowerCase();
}

/** Counts the words before the last sentence, or 0 when there is one sentence. */
function lastSentenceEnd(words: string[]): number {
  for (let i = words.length - 2; i >= 0; i--) {
    if (/[.?!…]["'”’)\]]*$/u.test(words[i]!)) return i + 1;
  }
  return 0;
}

/** Returns caption rows without Meet's controls. */
function findRows(region: Element): Element[] {
  const byClass = [...region.querySelectorAll(`.${ROW_CLASS}`)];
  if (byClass.length > 0) {
    return byClass.filter((row) => !isMeetControl(row));
  }

  // Avatar-backed rows are the fallback because Meet's controls have no avatar.
  const rows: Element[] = [];
  for (const avatar of region.querySelectorAll("img")) {
    let row: Element | null = avatar.parentElement;
    while (row !== null && row !== region && row.children.length < 2) {
      row = row.parentElement;
    }
    if (row === null || row === region || isMeetControl(row)) continue;
    if ((row.textContent ?? "").trim().length < 2) continue;
    if (!rows.includes(row)) rows.push(row);
  }
  return rows;
}

/** Excludes Meet controls that live inside the captions region. */
function isMeetControl(el: Element): boolean {
  if (el.matches('button, [role="button"], [role="toolbar"], [role="menu"]')) {
    return true;
  }
  // Keep a row that has a control only when it also has caption text.
  const control = el.querySelector('button, [role="button"]');
  if (control === null) return false;
  const withoutControl = (el.textContent ?? "").replace(control.textContent ?? "", "");
  return withoutControl.trim() === "";
}

function extractSpeaker(row: Element): string | undefined {
  const byClass = row.querySelector(`.${SPEAKER_CLASS}`);
  if (byClass !== null) {
    const name = (byClass.textContent ?? "").trim();
    return name === "" ? undefined : name;
  }

  // Fall back to a short first child.
  for (const child of row.children) {
    const text = (child.textContent ?? "").trim();
    if (text === "") continue;
    return text.length <= 64 && row.children.length > 1 ? text : undefined;
  }
  return undefined;
}

function extractText(row: Element): string {
  const spans = [...row.querySelectorAll(TEXT_CLASSES.map((cls) => `.${cls}`).join(", "))];
  // The classes can nest, so keep only outermost matches to avoid duplicate text.
  const outermost = spans.filter((span) => !spans.some((other) => other !== span && other.contains(span)));
  if (outermost.length > 0) {
    return outermost
      .map((span) => (span.textContent ?? "").trim())
      .filter((text) => text !== "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Fall back to row text without the speaker.
  const speaker = extractSpeaker(row);
  let text = (row.textContent ?? "").replace(/\s+/g, " ").trim();
  if (speaker !== undefined && text.startsWith(speaker)) {
    text = text.slice(speaker.length).trim();
  }
  return text;
}
