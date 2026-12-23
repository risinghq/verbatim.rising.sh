export const SEARCH_KINDS = ["title", "agenda", "line", "note"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

/** A stretch of a past lesson that matched a search. */
export type SearchHit = {
  kind: SearchKind;
  lessonId: string;
  lessonTitle: string | null;
  lessonStartedAt: number;
  /** The line to open at; null for a title or agenda match. */
  lineId: string | null;
  text: string;
};
