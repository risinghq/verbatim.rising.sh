/** Longest text OpenPronounce scores against one take. */
export const MAX_SCORED_TEXT_LENGTH = 600;

/** A practice take reads one part of a reading or talks about a topic. */
export const MAX_PRACTICE_MS = 180_000;

export type ScoreStatus = "scoring" | "complete" | "failed";

/** One word OpenPronounce heard differently from the expected text. */
export type ScoredWord = { word: string; expected: string; heard: string; confidence: number };

/** A take recorded at home on an agenda item, oldest first. */
export type PracticeTakeView = {
  id: string;
  url: string;
  /** The reading part the take reads; null for a topic. */
  expectedText: string | null;
  durationMs: number;
  recordedBy: string;
  createdAt: number;
  /** Null for a topic take, or when no scorer is configured. */
  score: ScoreView | null;
};

export type ScoreView = {
  status: ScoreStatus;
  expectedText: string;
  score: number | null;
  transcript: string | null;
  words: ScoredWord[];
  error: string | null;
};

export type RetryView = {
  id: string;
  url: string;
  durationMs: number;
  createdAt: number;
  recordedBy: string;
  score: ScoreView | null;
};
