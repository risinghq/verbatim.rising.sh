/** Names and shapes the Worker and the site both use. */

export const ROLES = ["tutor", "student"] as const;
export type Role = (typeof ROLES)[number];

/** A planned lesson holds an agenda and becomes `recording` when the pair's next call starts. */
export const LESSON_STATUSES = ["planned", "recording", "processing", "ready", "incomplete"] as const;
export type LessonStatus = (typeof LESSON_STATUSES)[number];

/** A topic is a line to talk about; a reading is a passage the student reads aloud. */
export const AGENDA_KINDS = ["topic", "reading"] as const;
export type AgendaKind = (typeof AGENDA_KINDS)[number];

export const MAX_TITLE_LENGTH = 120;
export const MAX_TOPIC_LENGTH = 300;
/** About a page of text: long enough for a reading, short enough to align in the browser. */
export const MAX_READING_LENGTH = 6000;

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

/** Longest text OpenPronounce scores against one take. */
export const MAX_SCORED_TEXT_LENGTH = 600;

/** WhisperX scores below this mark a word as unclearly said. */
export const UNCLEAR_WORD_SCORE = 0.35;

/** A correction is a phrase the student says in one take, so it stays short. */
export const MAX_CORRECTION_LENGTH = MAX_SCORED_TEXT_LENGTH;

/** A model take says one note's words, so the recorder stops itself at this length. */
export const MAX_MODEL_TAKE_MS = 30_000;

/** A practice take reads one part of a reading or talks about a topic. */
export const MAX_PRACTICE_MS = 180_000;

/** Joins pieces with spaces into runs no longer than the limit; a longer piece stays whole. */
function pack(pieces: string[], limit: number): string[] {
  const runs: string[] = [];
  let current = "";
  for (const piece of pieces) {
    const joined = current === "" ? piece : `${current} ${piece}`;
    if (joined.length <= limit) {
      current = joined;
    } else {
      if (current !== "") runs.push(current);
      current = piece;
    }
  }
  if (current !== "") runs.push(current);
  return runs;
}

function fitted(text: string, split: (text: string) => string[]): string[] {
  return text.length <= MAX_SCORED_TEXT_LENGTH ? [text] : pack(split(text), MAX_SCORED_TEXT_LENGTH);
}

const sentencesOf = (text: string): string[] =>
  (text.match(/[^.!?]+(?:[.!?]+["'”’)\]]*|$)/gu) ?? [text])
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "")
    .flatMap((sentence) => fitted(sentence, (long) => long.split(" ")));

/**
 * A reading in the parts a student records one at a time: its paragraphs, with
 * a paragraph too long to score packed into runs of whole sentences.
 */
export function readingParts(body: string): string[] {
  return body
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.replaceAll(/\s+/gu, " ").trim())
    .filter((paragraph) => paragraph !== "")
    .flatMap((paragraph) => fitted(paragraph, sentencesOf));
}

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

export const RUN_STATUSES = ["queued", "transcribing", "scoring", "complete", "failed"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export type SuggestionStatus = "pending" | "confirmed" | "dismissed";
export type ScoreStatus = "scoring" | "complete" | "failed";

/** One word OpenPronounce heard differently from the expected text. */
export type ScoredWord = { word: string; expected: string; heard: string; confidence: number };

export type Partner = {
  id: string;
  name: string;
  /** The Google profile photo URL, or null to show initials. */
  picture: string | null;
  role: Role | null;
};

/** Who sent an invite, and the role accepting it gives the viewer. */
export type InvitePreview = { inviter: { name: string; role: Role }; role: Role };

export type Me = {
  id: string;
  name: string;
  email: string;
  role: Role | null;
  /** Whether the person has read that a lesson room records them. Entering a room is their agreement. */
  seenRoomNotice: boolean;
  inviteCode: string | null;
  partner: Partner | null;
  picture: string | null;
  /** Lessons from a past partnership stay readable after the pair splits. */
  hasLessons: boolean;
  /** Review cards due now for a student; 0 for a tutor. */
  dueCards: number;
  /** Whether the pair's lesson room or Meet call is open now; false without a partner. */
  roomOpen: boolean;
};

export const MAX_NAME_LENGTH = 80;

/** What a guest link shows before joining. `open` is false once the lesson has ended. */
export type GuestInvite = { tutorName: string; open: boolean };

/** What a guest sees beside the call: the question being answered, if there is one. */
export type GuestRoom = { open: boolean; question: string | null };

/** Everything the account holds, as the export download returns it. Recordings stay on the site. */
export type AccountExport = {
  exportedAt: number;
  account: { name: string; email: string; role: Role | null };
  lessons: {
    id: string;
    title: string | null;
    startedAt: number;
    endedAt: number | null;
    status: LessonStatus;
    tutorName: string;
    studentName: string;
    agenda: { kind: AgendaKind; text: string; body: string | null }[];
    lines: { speaker: string | null; text: string; startMs: number; endMs: number }[];
    notes: {
      lineOrder: number;
      type: AnnotationType;
      note: string;
      correction: string | null;
      syllables: string | null;
      author: string;
      createdAt: number;
    }[];
  }[];
  cards: { lessonId: string; note: string; dueAt: number; repetitions: number; lastGrade: number | null }[];
  takes: { kind: "practice" | "retry"; durationMs: number; score: number | null; createdAt: number }[];
};

export type LessonSummary = {
  id: string;
  title: string | null;
  /** The topic and reading titles, in agenda order. */
  agenda: string[];
  startedAt: number;
  endedAt: number | null;
  status: LessonStatus;
  hasAudio: boolean;
  audioDurationMs: number | null;
  annotationCount: number;
  partnerName: string | null;
  viewerRole: Role;
};

export type AudioRef = { url: string; durationMs: number | null; offsetMs: number };

/** A word WhisperX heard in the recording, timed on the lesson clock. */
export type HeardWord = { word: string; startMs: number; endMs: number; score: number | null };

/** The tutor's recording of how to say a noted line. */
export type ModelTake = { url: string; durationMs: number };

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

/**
 * One sample of a pen stroke: x and y from the anchor word's top-left corner,
 * in units of that word's line height, then pressure from 0 to 1. Em-like
 * units keep a mark on its word at any text size or line width.
 */
export type InkPoint = [x: number, y: number, pressure: number];

export const MAX_INK_POINTS = 2000;
/** How far a point may sit from its anchor word, in line heights. */
export const MAX_INK_REACH = 40;

export type InkStrokeView = {
  id: string;
  lineId: string;
  /** The anchor word's range in the line text. */
  charStart: number;
  charEnd: number;
  type: AnnotationType;
  points: InkPoint[];
  isOwn: boolean;
};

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

export type QuestionView = {
  id: string;
  topic: Topic;
  difficulty: Difficulty;
  prompt: string;
  tags: string[];
};

export type Question = QuestionView & { createdAt: number; updatedAt: number; usageCount: number };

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

export type AgendaItemView = {
  id: string;
  kind: AgendaKind;
  /** The topic, or the reading's title. */
  text: string;
  /** The reading passage; null for a topic. */
  body: string | null;
  /** The bank question a topic copied; null for one written by hand. */
  questionId: string | null;
  /** The review card a topic drills; null for any other topic. */
  cardId: string | null;
  authorId: string;
  authorName: string | null;
  /** The viewer wrote it and can still change it: false on a read-only lesson. */
  isOwn: boolean;
  createdAt: number;
  takes: PracticeTakeView[];
};

/** The time the pair spent on one agenda item in the room. */
export type TurnView = {
  id: string;
  agendaItemId: string;
  startedBy: string;
  startedAt: number;
  /** Null while the pair is on it. */
  endedAt: number | null;
};

/** A line heard live in the room. startMs counts from the lesson's start. */
export type BoardLine = {
  id: string;
  speakerId: string | null;
  speakerLabel: string | null;
  text: string;
  startMs: number;
};

/** An earlier turn on the same agenda item as the shown one, read-only on the board. */
export type EarlierTake = {
  turnId: string;
  /** Its place among the turns on that item, from 1. */
  number: number;
  lines: BoardLine[];
};

/** The review card the shown turn drills. */
export type DrillCard = {
  id: string;
  type: AnnotationType;
  /** The line as the student said it, with the noted words between charStart and charEnd. */
  said: string;
  charStart: number | null;
  charEnd: number | null;
  /** The back of the card. Null for the student until the turn ends. */
  answer: { note: string; correction: string | null; syllables: string | null } | null;
  /** The card was graded after the shown turn began. */
  graded: boolean;
};

/** A due card the tutor can put on the agenda. */
export type DueChoice = { id: string; type: AnnotationType; text: string };

/** What the room's board shows: the agenda and the turns taken on it, oldest first. */
export type SessionBoard = {
  agenda: AgendaItemView[];
  turns: TurnView[];
  /** The lines said in the open turn, else the last turn, else the last few said. */
  lines: BoardLine[];
  /** The last few earlier takes on the shown turn's question, newest first. */
  earlier: EarlierTake[];
  /** The notes on those lines and on the earlier takes. */
  annotations: AnnotationView[];
  /** The ink on `lines` only. */
  ink: InkStrokeView[];
  /** The tagged answer those lines give to a bank question, which carries the rubric. */
  answer: SegmentView | null;
  /** The bank, for the tutor to add from; empty for the student. */
  bank: QuestionView[];
  /** The card the shown turn drills; null when it drills none. */
  card: DrillCard | null;
  /** Due cards not yet on the agenda, for the tutor to add from; empty for the student. */
  due: DueChoice[];
  viewerRole: Role;
  /** Whether the lesson is over, so a room still showing it moves on to the lesson page. */
  ended: boolean;
};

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

export type Review = {
  lesson: {
    id: string;
    title: string | null;
    startedAt: number;
    endedAt: number | null;
    status: LessonStatus;
    tutorId: string;
    studentId: string;
    tutorName: string | null;
    studentName: string | null;
    viewerId: string;
    viewerRole: Role;
    /** From a past partnership: readable, and only the student's own study (grades, retries, takes) can change. */
    readOnly: boolean;
  };
  audio: AudioRef | null;
  /** JSON HeardWord[] of the latest complete analysis; null when none. */
  heardWordsUrl: string | null;
  agenda: AgendaItemView[];
  /** The goes at each question in the room, in order. Empty for an uploaded lesson. */
  turns: TurnView[];
  lines: LineView[];
  annotations: AnnotationView[];
  ink: InkStrokeView[];
  /** Null for the student, who sees neither runs nor unconfirmed suggestions. */
  analysis: {
    run: RunView | null;
    suggestions: SuggestionView[];
    confirmedCount: number;
    dismissedCount: number;
  } | null;
  segments: SegmentView[];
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

export type LessonTrend = {
  id: string;
  startedAt: number;
  status: LessonStatus;
  spanMs: number;
  lineCount: number;
  totalWords: number;
  studentWords: number;
  /** The share of the student's words in English lines, 0 to 1. Null with no telling line. */
  studentEnglishShare: number | null;
  wordsPerMinute: number | null;
  annotationCount: number;
  annotationsByType: Partial<Record<AnnotationType, number>>;
  fillerCount: number;
  fillerPer100Words: number | null;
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
  student: { id: string; name: string } | null;
  viewerRole: Role | null;
  lessons: LessonTrend[];
  recurring: RecurringTerm[];
  totals: {
    lessonCount: number;
    lessonsWithTranscript: number;
    annotationCount: number;
    totalWords: number;
    fillerCount: number;
  };
};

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

export * from "./scheduling";
