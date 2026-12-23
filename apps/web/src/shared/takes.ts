/** Longest text the pronunciation scorer takes against one take. */
export const MAX_SCORED_TEXT_LENGTH = 600;

/** A practice take reads one part of a reading or talks about a topic. */
export const MAX_PRACTICE_MS = 180_000;

export type ScoreStatus = "scoring" | "complete" | "failed";

/** One sound of a word that the student missed, in phonetic symbols. */
export type MissedSound = {
  word: string;
  expected: string;
  /** Null when the sound was left out. */
  heard: string | null;
  confidence: number;
};

/** A recording of the student: a retry of a card, or practice on an agenda item. */
export type TakeView = {
  id: string;
  url: string;
  /** What the take should say; null for a topic. */
  expectedText: string | null;
  durationMs: number;
  recordedBy: string;
  createdAt: number;
  /** Null when nothing scores it: a topic, a long text, or no scorer configured. */
  score: ScoreView | null;
};

export type ScoreView = {
  status: ScoreStatus;
  score: number | null;
  /** The surest first. */
  misses: MissedSound[];
  error: string | null;
};
