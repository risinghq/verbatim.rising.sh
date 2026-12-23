import type { AnnotationType } from "./notes";

export type LessonTrend = {
  id: string;
  startedAt: number;
  studentWords: number;
  /** The share of the student's words in English lines, 0 to 1. Null with no telling line. */
  studentEnglishShare: number | null;
  /** The student's pace over the time they speak, so the tutor's turns do not slow it. */
  studentWordsPerMinute: number | null;
  annotationCount: number;
  studentFillersPer100Words: number | null;
};

export type TermOccurrence = {
  annotationId: string;
  lessonId: string;
  lessonStartedAt: number;
  type: AnnotationType;
  note: string;
  lineText: string | null;
  anchored: boolean;
};

export type RecurringTerm = {
  term: string;
  count: number;
  lessonCount: number;
  types: AnnotationType[];
  lastSeenAt: number;
  anchoredCount: number;
  occurrences: TermOccurrence[];
};

export type Trends = {
  lessons: LessonTrend[];
  recurring: RecurringTerm[];
};
