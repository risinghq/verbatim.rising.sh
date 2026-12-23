import { MAX_SCORED_TEXT_LENGTH } from "./takes";

export const ANNOTATION_TYPES = [
  "pronunciation",
  "grammar",
  "word-choice",
  "filler",
  "interview-structure",
  "technical",
] as const;
export type AnnotationType = (typeof ANNOTATION_TYPES)[number];

export type AnnotationSource = "tutor" | "auto";

/** These notes ask the student to say the words again even without a correction. */
export const RETRY_TYPES: readonly AnnotationType[] = ["pronunciation", "filler"];

/** A correction is a phrase the student says in one take, so it stays short. */
export const MAX_CORRECTION_LENGTH = MAX_SCORED_TEXT_LENGTH;

/** A model take says one note's words, so the recorder stops itself at this length. */
export const MAX_MODEL_TAKE_MS = 30_000;

/** A note asks for a recorded take when it is about sound, or when it proposes wording to say. */
export const takesRetry = (note: { type: AnnotationType; correction: string | null }) =>
  RETRY_TYPES.includes(note.type) || note.correction !== null;

/** A pronunciation note can split its words into syllables and stress one of them. */
export type Syllables = { parts: string[]; stress: number | null };

export const MAX_SYLLABLES_LENGTH = 80;

const STRESS_MARK = "ˈ";

const LEADING_STRESS = /^[ˈ'’]+/u;

/**
 * Reads syllables as a tutor types them ("li-'brar-y") or as they are stored
 * ("li·ˈbrar·y"): "-", "·", "." and spaces split parts, and a leading "ˈ" or
 * apostrophe marks the stress. Only the first stressed part counts.
 */
export function parseSyllables(text: string): Syllables {
  const parts: string[] = [];
  let stress: number | null = null;
  for (const raw of text.split(/[-·.\s]+/u)) {
    const part = raw.replace(LEADING_STRESS, "");
    if (part === "") continue;
    if (stress === null && part !== raw) stress = parts.length;
    parts.push(part);
  }
  return { parts, stress };
}

/** The stored form joins parts with "·"; the input field joins them with "-". */
export const formatSyllables = ({ parts, stress }: Syllables, joiner = "·") =>
  parts.map((part, index) => (index === stress ? STRESS_MARK + part : part)).join(joiner);

/** The tutor's recording of how to say a noted line. */
export type ModelTake = { url: string; durationMs: number };

export type AnnotationView = {
  id: string;
  lineId: string;
  type: AnnotationType;
  note: string;
  /** The wording the student should have said instead of the noted words. */
  correction: string | null;
  /** A pronunciation note's syllables in the stored form of `formatSyllables`. */
  syllables: string | null;
  charStart: number | null;
  charEnd: number | null;
  authorId: string;
  authorName: string | null;
  /** The viewer wrote it and can still change it: false on a read-only lesson. */
  isOwn: boolean;
  source: AnnotationSource;
  createdAt: number;
  model: ModelTake | null;
};
