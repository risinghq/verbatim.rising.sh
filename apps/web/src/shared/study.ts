import type { AudioRef } from "./lesson";
import type { AnnotationType, AnnotationSource, ModelTake } from "./notes";
import type { RetryView } from "./takes";

export type DeckCard = {
  id: string;
  dueAt: number;
  interval: number;
  ease: number;
  repetitions: number;
  lapses: number;
  lastReviewedAt: number | null;
  lastGrade: number | null;
  annotation: {
    id: string;
    type: AnnotationType;
    note: string;
    correction: string | null;
    syllables: string | null;
    charStart: number | null;
    charEnd: number | null;
    authorName: string | null;
    source: AnnotationSource;
    createdAt: number;
    model: ModelTake | null;
  };
  line: { text: string; startMs: number; endMs: number; speakerName: string | null };
  lesson: { id: string; title: string | null; startedAt: number; audio: AudioRef | null };
};

export type DueCard = DeckCard & {
  retries: RetryView[];
};

export type ReviewQueue = {
  due: DueCard[];
  upcoming: { total: number; withinWeek: number; nextDueAt: number | null };
};

export type CardDeck = {
  cards: DeckCard[];
  counts: { total: number; due: number; newCards: number; learning: number; mature: number };
};
