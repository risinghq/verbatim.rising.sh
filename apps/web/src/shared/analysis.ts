/** WhisperX scores below this mark a word as unclearly said. */
export const UNCLEAR_WORD_SCORE = 0.35;

export const RUN_STATUSES = ["queued", "transcribing", "scoring", "complete", "failed"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export type SuggestionStatus = "pending" | "confirmed" | "dismissed";

/** A word WhisperX heard in the recording, timed on the lesson clock. */
export type HeardWord = { word: string; startMs: number; endMs: number; score: number | null };

export type RunView = {
  id: string;
  status: RunStatus;
  requestedAt: number;
  completedAt: number | null;
  error: string | null;
  wordsRead: number | null;
  suggestionsCreated: number | null;
};

export type SuggestionView = {
  id: string;
  lineId: string;
  note: string;
  charStart: number | null;
  charEnd: number | null;
  confidence: number | null;
  createdAt: number;
};
