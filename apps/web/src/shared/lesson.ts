import type { Role } from "./people";

/** A planned lesson holds an agenda and becomes `recording` when the pair's next call starts. */
export const LESSON_STATUSES = ["planned", "recording", "processing", "ready", "incomplete"] as const;

export type LessonStatus = (typeof LESSON_STATUSES)[number];

export const MAX_TITLE_LENGTH = 120;

export type LessonSummary = {
  id: string;
  title: string | null;
  /** The topic and reading titles, in agenda order. */
  agenda: string[];
  startedAt: number;
  endedAt: number | null;
  status: LessonStatus;
  audioDurationMs: number | null;
  annotationCount: number;
  partnerName: string | null;
  viewerRole: Role;
};

export type AudioRef = { url: string; durationMs: number | null; offsetMs: number };

/** The two languages a lesson switches between. */
export type Language = "es" | "en";

export type LineView = {
  id: string;
  speakerId: string | null;
  speakerLabel: string | null;
  speakerName: string | null;
  text: string;
  startMs: number;
  endMs: number;
  order: number;
  /** Null when the line's words do not tell. */
  language: Language | null;
};
