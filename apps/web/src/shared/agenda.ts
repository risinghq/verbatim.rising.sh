import { MAX_SCORED_TEXT_LENGTH, type PracticeTakeView } from "./takes";

/** A topic is a line to talk about; a reading is a passage the student reads aloud. */
export const AGENDA_KINDS = ["topic", "reading"] as const;

export type AgendaKind = (typeof AGENDA_KINDS)[number];

export const MAX_TOPIC_LENGTH = 300;

/** About a page of text: long enough for a reading, short enough to align in the browser. */
export const MAX_READING_LENGTH = 6000;

/** Joins pieces with spaces into runs no longer than the limit; a longer piece stays whole. */
function pack(pieces: string[], limit: number): string[] {
  const runs: string[] = [];
  let current = "";
  for (const piece of pieces) {
    const joined = current === "" ? piece : `${current} ${piece}`;
    if (joined.length <= limit) {
      current = joined;
    } else {
      if (current !== "") runs.push(current);
      current = piece;
    }
  }
  if (current !== "") runs.push(current);
  return runs;
}

function fitted(text: string, split: (text: string) => string[]): string[] {
  return text.length <= MAX_SCORED_TEXT_LENGTH ? [text] : pack(split(text), MAX_SCORED_TEXT_LENGTH);
}

const sentencesOf = (text: string): string[] =>
  (text.match(/[^.!?]+(?:[.!?]+["'”’)\]]*|$)/gu) ?? [text])
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "")
    .flatMap((sentence) => fitted(sentence, (long) => long.split(" ")));

/**
 * A reading in the parts a student records one at a time: its paragraphs, with
 * a paragraph too long to score packed into runs of whole sentences.
 */
export function readingParts(body: string): string[] {
  return body
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.replaceAll(/\s+/gu, " ").trim())
    .filter((paragraph) => paragraph !== "")
    .flatMap((paragraph) => fitted(paragraph, sentencesOf));
}

export type AgendaItemView = {
  id: string;
  kind: AgendaKind;
  /** The topic, or the reading's title. */
  text: string;
  /** The reading passage; null for a topic. */
  body: string | null;
  /** The bank question a topic copied; null for one written by hand. */
  questionId: string | null;
  /** The review card a topic drills; null for any other topic. */
  cardId: string | null;
  authorId: string;
  authorName: string | null;
  /** The viewer wrote it and can still change it: false on a read-only lesson. */
  isOwn: boolean;
  createdAt: number;
  takes: PracticeTakeView[];
};
