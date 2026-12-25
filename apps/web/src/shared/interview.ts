export const TOPICS = ["algorithms", "system-design", "behavioral", "fundamentals"] as const;
export type Topic = (typeof TOPICS)[number];

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const RUBRIC_RATINGS = ["strong", "developing", "needs-work"] as const;
export type RubricRating = (typeof RUBRIC_RATINGS)[number];

export const RUBRIC_DIMENSIONS = ["structure", "conciseness", "tradeoffs", "vocabulary"] as const;
export type RubricDimension = (typeof RUBRIC_DIMENSIONS)[number];

export type RubricEntry = { rating?: RubricRating; note?: string };

export type Rubric = Record<RubricDimension, RubricEntry>;

export type QuestionView = {
  id: string;
  topic: Topic;
  difficulty: Difficulty;
  prompt: string;
  tags: string[];
};

export type Question = QuestionView & {
  createdAt: number;
  updatedAt: number;
  usageCount: number;
  /** The reader wrote it, so they may edit or delete it. */
  mine: boolean;
};

export type SegmentView = {
  id: string;
  questionId: string;
  question: QuestionView | null;
  startLineId: string;
  endLineId: string;
  startOrder: number;
  endOrder: number;
  createdAt: number;
  rubric: (Rubric & { authorName: string | null; updatedAt: number }) | null;
};
