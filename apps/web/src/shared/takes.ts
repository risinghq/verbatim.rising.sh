/** Longest text OpenPronounce scores against one take. */
export const MAX_SCORED_TEXT_LENGTH = 600;

/** A practice take reads one part of a reading or talks about a topic. */
export const MAX_PRACTICE_MS = 180_000;

export type ScoreStatus = "scoring" | "complete" | "failed";

/** One word OpenPronounce heard differently from the expected text. */
export type ScoredWord = { word: string; expected: string; heard: string; confidence: number };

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
  transcript: string | null;
  words: ScoredWord[];
  error: string | null;
};
