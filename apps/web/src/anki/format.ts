import { parseSyllables } from "../shared/notes";
import type { DeckCard } from "../shared/study";
import { CARD_PROMPTS, NOTE_TYPES } from "../lib/labels";

export const DEFAULT_ANKI_DECK = "Verbatim";

export type AnkiFormatOptions = {
  /** Root deck name in Anki. */
  deckName?: string;
  /** Put each lesson in a subdeck ("Verbatim::2026-12-15 Title"). */
  groupByLesson?: boolean;
};

export type AnkiNoteFields = {
  guid: string;
  deck: string;
  front: string;
  back: string;
  tags: string[];
};

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function sanitizeDeckSegment(raw: string): string {
  return raw
    .replaceAll("::", " - ")
    .replaceAll(/[\r\n\t]+/gu, " ")
    .trim();
}

export function ankiDeckForCard(card: DeckCard, options: AnkiFormatOptions = {}): string {
  const root = sanitizeDeckSegment(options.deckName || DEFAULT_ANKI_DECK) || DEFAULT_ANKI_DECK;
  if (!options.groupByLesson) return root;
  const day = isoDay(card.lesson.startedAt);
  const title = card.lesson.title ? sanitizeDeckSegment(card.lesson.title) : "";
  const segment = title ? `${day} ${title}` : `Lesson ${day}`;
  return `${root}::${segment}`;
}

/** Stable identifier so re-importing an `.apkg` updates the existing note instead of duplicating it. */
export function ankiNoteGuid(cardId: string): string {
  return `vbm-${cardId.replaceAll("-", "")}`;
}

export function ankiAudioFilename(annotationId: string, extension = "webm"): string {
  return `verbatim-model-${annotationId}.${extension}`;
}

function formatLineHtml(text: string, charStart: number | null, charEnd: number | null): string {
  if (
    charStart === null ||
    charEnd === null ||
    charStart < 0 ||
    charEnd > text.length ||
    charStart >= charEnd
  ) {
    return escapeHtml(text);
  }
  const before = escapeHtml(text.slice(0, charStart));
  const target = escapeHtml(text.slice(charStart, charEnd));
  const after = escapeHtml(text.slice(charEnd));
  return `${before}<mark class="vbm-mark">${target}</mark>${after}`;
}

function syllablesHtml(stored: string): string {
  const { parts, stress } = parseSyllables(stored);
  return parts
    .map((part, index) => (index === stress ? `<b>${escapeHtml(part)}</b>` : escapeHtml(part)))
    .join(`<span class="vbm-dot">·</span>`);
}

function inlineHtml(text: string): string {
  return escapeHtml(text).replaceAll(/\r?\n/gu, "<br>");
}

/** Builds the Anki Front/Back HTML, deck path, GUID and tags for one card. */
export function formatAnkiNote(
  card: DeckCard,
  options: AnkiFormatOptions & { audioFilename?: string | null } = {},
): AnkiNoteFields {
  const { label } = NOTE_TYPES[card.annotation.type];
  const prompt = CARD_PROMPTS[card.annotation.type];
  const lineHtml = formatLineHtml(card.line.text, card.annotation.charStart, card.annotation.charEnd);

  const front = [
    `<div class="vbm-badge vbm-${card.annotation.type}">${escapeHtml(label)}</div>`,
    `<blockquote class="vbm-line">${lineHtml}</blockquote>`,
    `<div class="vbm-prompt">${escapeHtml(prompt)}</div>`,
  ].join("");

  const backParts: string[] = [];
  if (card.annotation.syllables) {
    backParts.push(`<div class="vbm-syllables">${syllablesHtml(card.annotation.syllables)}</div>`);
  }
  if (card.annotation.correction) {
    backParts.push(
      `<div class="vbm-correction"><strong>Say:</strong> &ldquo;${inlineHtml(card.annotation.correction)}&rdquo;</div>`,
    );
  }
  if (card.annotation.note) {
    backParts.push(`<div class="vbm-note">${inlineHtml(card.annotation.note)}</div>`);
  }
  if (options.audioFilename) {
    backParts.push(`<div class="vbm-audio">[sound:${options.audioFilename}]</div>`);
  }
  const metaParts: string[] = [];
  if (card.lesson.title) metaParts.push(escapeHtml(card.lesson.title));
  metaParts.push(isoDay(card.lesson.startedAt));
  if (card.annotation.authorName) metaParts.push(`noted by ${escapeHtml(card.annotation.authorName)}`);
  backParts.push(`<div class="vbm-meta">${metaParts.join(" &middot; ")}</div>`);

  const tags = ["verbatim", `verbatim::${card.annotation.type}`, `lesson::${isoDay(card.lesson.startedAt)}`];

  return {
    guid: ankiNoteGuid(card.id),
    deck: ankiDeckForCard(card, options),
    front,
    back: backParts.join(""),
    tags,
  };
}

/** CSS embedded in the Verbatim Anki note type. */
export const ANKI_CARD_CSS = `.card {
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
  font-size: 17px;
  line-height: 1.55;
  color: #1f2328;
  background: #ffffff;
  max-width: 580px;
  margin: 0 auto;
  padding: 20px;
  text-align: left;
}
.card.nightMode {
  color: #e6edf3;
  background: #161b22;
}
.vbm-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 12px;
  background: #eaeef2;
  color: #57606a;
}
.vbm-pronunciation { background: #f3e8ff; color: #6b21a8; }
.vbm-grammar { background: #dbeafe; color: #1d4ed8; }
.vbm-word-choice { background: #dcfce7; color: #15803d; }
.vbm-filler { background: #fef9c3; color: #854d0e; }
.vbm-interview-structure { background: #ffedd5; color: #c2410c; }
.vbm-technical { background: #fee2e2; color: #b91c1c; }
.vbm-line {
  margin: 0 0 12px;
  padding-left: 12px;
  border-left: 3px solid #9ca3af;
  font-size: 19px;
}
.vbm-mark {
  background: #fef08a;
  color: inherit;
  padding: 0 3px;
  border-radius: 3px;
}
.nightMode .vbm-mark {
  background: #713f12;
}
.vbm-prompt {
  font-size: 13px;
  color: #6b7280;
}
.vbm-syllables {
  margin-top: 12px;
  font-size: 20px;
}
.vbm-syllables b {
  color: #6b21a8;
}
.nightMode .vbm-syllables b {
  color: #d8b4fe;
}
.vbm-dot {
  padding: 0 2px;
  color: #9ca3af;
}
.vbm-correction {
  margin-top: 12px;
  font-size: 18px;
}
.vbm-note {
  margin-top: 10px;
  color: #4b5563;
}
.nightMode .vbm-note,
.nightMode .vbm-prompt,
.nightMode .vbm-meta {
  color: #9ca3af;
}
.vbm-audio {
  margin-top: 12px;
}
.vbm-meta {
  margin-top: 16px;
  font-size: 12px;
  color: #6b7280;
}
`;
