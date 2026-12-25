import type {
  agendaItems,
  annotations,
  cards,
  inkStrokes,
  lessons,
  lines,
  questions,
  runs,
  segments,
  suggestions,
  takes,
} from "../../src/server/db/schema.ts";
import type { InkPoint } from "../../src/shared/ink.ts";
import { applyReview, DAY_MS, newCardState, type Grade } from "../../src/shared/scheduling.ts";
import { durationOf, timed } from "./audio.ts";
import { people } from "./people.ts";
import {
  interview,
  interviewNotes,
  pastTalks,
  smallTalk,
  smallTalkNotes,
  type SeedNote,
  type SpokenLine,
} from "./transcript.ts";

export const RECORDING_KEY = "seed/interview.wav";
export const TAKE_KEY = "seed/take.wav";
export const WORDS_KEY = "seed/words.json";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

type Pair = { tutorId: string; studentId: string };
type Lesson = typeof lessons.$inferInsert;
type Note = typeof annotations.$inferInsert;
type Card = typeof cards.$inferInsert;
type Take = typeof takes.$inferInsert;

/** The rows of every table a lesson fills, in the order their references need. */
export type LessonRows = {
  questions: (typeof questions.$inferInsert)[];
  lessons: Lesson[];
  agendaItems: (typeof agendaItems.$inferInsert)[];
  lines: (typeof lines.$inferInsert)[];
  annotations: Note[];
  inkStrokes: (typeof inkStrokes.$inferInsert)[];
  cards: Card[];
  takes: Take[];
  segments: (typeof segments.$inferInsert)[];
  runs: (typeof runs.$inferInsert)[];
  suggestions: (typeof suggestions.$inferInsert)[];
};

export function lessonRows(now: number): LessonRows {
  const rows: LessonRows = {
    questions: [],
    lessons: [],
    agendaItems: [],
    lines: [],
    annotations: [],
    inkStrokes: [],
    cards: [],
    takes: [],
    segments: [],
    runs: [],
    suggestions: [],
  };

  plannedPair(rows, now);
  busyPair(rows, now);
  pairOnACall(rows, now);
  studentLeftAlone(rows, now);
  return rows;
}

function plannedPair(rows: LessonRows, now: number): void {
  const pair = { tutorId: "carla", studentId: "diego" };
  rows.lessons.push({ ...pair, id: "first-plan", startedAt: now - HOUR_MS, status: "planned" });
  addAgenda(rows, "first-plan", "carla", now, ["What you do at work", "A film you would watch again"]);
}

function busyPair(rows: LessonRows, now: number): void {
  const pair = { tutorId: "elena", studentId: "max" };
  addQuestions(rows, now);

  rows.lessons.push({ ...pair, id: "next", startedAt: now - 2 * HOUR_MS, status: "planned" });
  addAgenda(rows, "next", "elena", now, [
    "Tell me about a project that failed and what you would keep from it if you started again tomorrow",
    "Small talk: the weekend",
  ]);
  addReading(rows, "next", "elena", now);

  rows.lessons.push(
    {
      ...pair,
      ...held(now - 3 * HOUR_MS),
      id: "writing",
      title: "System design basics",
      status: "processing",
    },
    {
      ...pair,
      ...held(eveningOf(now - 5 * DAY_MS)),
      id: "cut",
      title: "A call that dropped",
      status: "incomplete",
    },
  );
  addFullLesson(rows, pair, eveningOf(now - 2 * DAY_MS));
  addPastLessons(rows, pair, now);
}

/** The lesson that has everything a lesson page can show. */
function addFullLesson(rows: LessonRows, pair: Pair, startedAt: number): void {
  const id = "full";
  rows.lessons.push({
    ...pair,
    ...held(startedAt),
    id,
    title: "Mock interview: a disagreement at work, then designing a link shortener",
    status: "ready",
    audioKey: RECORDING_KEY,
    audioType: "audio/wav",
    audioDurationMs: durationOf(timed(interview)),
    audioOffsetMs: 0,
  });
  addAgenda(rows, id, pair.tutorId, startedAt, ["A time you disagreed with a colleague"]);
  addReading(rows, id, pair.tutorId, startedAt);
  addLines(rows, id, pair, interview);
  addNotes(rows, id, pair, interviewNotes, startedAt, gradesOfNote);
  addInk(rows, id, pair.tutorId, startedAt);
  addTakes(rows, id, pair.studentId, startedAt);
  addSegments(rows, id, pair.tutorId, startedAt);
  addAnalysis(rows, id, pair.tutorId, startedAt);
}

const PAST_LESSONS = 26;

/** Three months of lessons, two a week, so lists are long and trends have something to draw. */
function addPastLessons(rows: LessonRows, pair: Pair, now: number): void {
  for (let index = 0; index < PAST_LESSONS; index++) {
    const id = `past-${index}`;
    const startedAt = eveningOf(now - (8 + index * 3.5) * DAY_MS);
    const { title, lines, notes } = pastTalks[index % pastTalks.length]!;
    rows.lessons.push({ ...pair, ...held(startedAt), id, title, status: "ready" });
    // The further back, the slower the student spoke.
    addLines(rows, id, pair, lines, 400 + index * 8);
    addNotes(rows, id, pair, notes, startedAt, () => (index % 4 === 0 ? [4, 2] : [4, 5, 5]));
  }
}

/** Seven in the evening of that day, when the pair meets. */
function eveningOf(time: number): number {
  return new Date(time).setHours(19, 0, 0, 0);
}

function pairOnACall(rows: LessonRows, now: number): void {
  const pair = { tutorId: "hugo", studentId: "ines" };
  rows.lessons.push({
    ...pair,
    id: "live",
    startedAt: now - 12 * MINUTE_MS,
    status: "recording",
    meetUrl: "https://meet.google.com/abc-defg-hij",
  });
  addAgenda(rows, "live", "hugo", now, ["Your week", "Ordering food by phone"]);
  addLines(rows, "live", pair, smallTalk);

  // Reviewed today, so nothing is due.
  rows.lessons.push({
    ...pair,
    ...held(now - DAY_MS),
    id: "before-live",
    title: "Introductions",
    status: "ready",
  });
  addLines(rows, "before-live", pair, smallTalk);
  addNotes(rows, "before-live", pair, smallTalkNotes, now - HOUR_MS, () => [5]);
}

function studentLeftAlone(rows: LessonRows, now: number): void {
  const pair = { tutorId: "gone", studentId: "jon" };
  rows.lessons.push({
    ...pair,
    ...held(now - 20 * DAY_MS),
    id: "kept",
    title: "Last lesson",
    status: "ready",
  });
  addLines(rows, "kept", pair, smallTalk);
  addNotes(rows, "kept", pair, smallTalkNotes, now - 20 * DAY_MS, () => []);
}

const held = (startedAt: number) => ({ startedAt, endedAt: startedAt + 50 * MINUTE_MS });

const QUESTIONS: Omit<LessonRows["questions"][number], "id" | "createdBy" | "createdAt" | "updatedAt">[] = [
  {
    topic: "behavioral",
    difficulty: "medium",
    prompt: "Tell me about a time you disagreed with a colleague.",
    tags: ["conflict", "past tense"],
  },
  {
    topic: "system-design",
    difficulty: "hard",
    prompt:
      "Design a service that shortens links for a million people a day. Cover how you make the codes, where you store them, and what happens when a data center goes down.",
    tags: ["storage", "caching", "failure", "numbers", "trade-offs"],
  },
  {
    topic: "algorithms",
    difficulty: "easy",
    prompt: "How would you find the first repeated letter in a word?",
    tags: [],
  },
  {
    topic: "fundamentals",
    difficulty: "medium",
    prompt: "What happens when you type an address in a browser?",
    tags: ["network"],
  },
  {
    topic: "behavioral",
    difficulty: "easy",
    prompt: "Why do you want to leave your job?",
    tags: ["small talk"],
  },
  {
    topic: "algorithms",
    difficulty: "hard",
    prompt: "Explain how you would merge many sorted files.",
    tags: [],
  },
  {
    topic: "fundamentals",
    difficulty: "easy",
    prompt: "What is the difference between a process and a thread?",
    tags: [],
  },
];

/** Every third question is another tutor's, so the bank shows ones the reader cannot edit. */
function addQuestions(rows: LessonRows, now: number): void {
  QUESTIONS.forEach((question, index) => {
    const createdAt = now - (30 - index) * DAY_MS;
    rows.questions.push({
      ...question,
      id: `question-${index}`,
      createdBy: index % 3 === 2 ? "hugo" : "elena",
      createdAt,
      updatedAt: createdAt,
    });
  });
}

function addAgenda(
  rows: LessonRows,
  lessonId: string,
  authorId: string,
  createdAt: number,
  topics: string[],
): void {
  topics.forEach((text, index) =>
    rows.agendaItems.push({
      id: `${lessonId}-topic-${index}`,
      lessonId,
      authorId,
      kind: "topic",
      text,
      createdAt: createdAt + index,
    }),
  );
}

function addReading(rows: LessonRows, lessonId: string, authorId: string, createdAt: number): void {
  rows.agendaItems.push({
    id: `${lessonId}-reading`,
    lessonId,
    authorId,
    kind: "reading",
    text: "The coast of Peru",
    body: "Peru has a long, dry coast. Cold water from the south brings fish, and the fish bring birds.\n\nFor centuries people have lived in the valleys, where rivers cross the desert on their way to the sea.",
    createdAt: createdAt + 100,
  });
}

function addLines(
  rows: LessonRows,
  lessonId: string,
  pair: Pair,
  spoken: SpokenLine[],
  wordMs?: number,
): void {
  timed(spoken, wordMs).forEach(({ speaker, text, startMs, endMs }, ord) => {
    const speakerId = speaker === "tutor" ? pair.tutorId : pair.studentId;
    rows.lines.push({
      id: lineId(lessonId, ord),
      lessonId,
      speakerId,
      speakerLabel: people.find((person) => person.id === speakerId)?.name,
      text,
      startMs,
      endMs,
      ord,
    });
  });
}

const lineId = (lessonId: string, ord: number) => `${lessonId}-line-${ord}`;

/** Finds words in a lesson's student lines, as the range a note or a mark covers. */
function rangeOf(rows: LessonRows, lessonId: string, words: string) {
  const studentId = rows.lessons.find((lesson) => lesson.id === lessonId)?.studentId;
  const line = rows.lines.find(
    (each) => each.lessonId === lessonId && each.speakerId === studentId && each.text.includes(words),
  );
  if (!line) throw new Error(`No student line of ${lessonId} says "${words}"`);
  const charStart = line.text.indexOf(words);
  return { lineId: line.id, charStart, charEnd: charStart + words.length };
}

/** Some cards never reviewed, some failed and some known for long. */
const gradesOfNote = (index: number): Grade[] => [[], [4, 4, 5], [2]][index % 3] as Grade[];

function addNotes(
  rows: LessonRows,
  lessonId: string,
  pair: Pair,
  notes: SeedNote[],
  createdAt: number,
  gradesOf: (index: number) => Grade[],
): void {
  notes.forEach(({ words, ...note }, index) => {
    const id = `${lessonId}-note-${index}`;
    rows.annotations.push({
      ...note,
      ...rangeOf(rows, lessonId, words),
      id,
      lessonId,
      authorId: pair.tutorId,
      source: "tutor",
      createdAt: createdAt + index,
      ...(note.type === "pronunciation" &&
        lessonId === "full" && { modelAudioKey: TAKE_KEY, modelDurationMs: 1900 }),
    });
    rows.cards.push({
      id: `${id}-card`,
      lessonId,
      annotationId: id,
      studentId: pair.studentId,
      ...reviewed(createdAt, gradesOf(index)),
    });
  });
}

/** A card's state after these grades, each given on the day it was due. */
function reviewed(createdAt: number, grades: Grade[]) {
  let state = newCardState(createdAt);
  let lastReviewedAt: number | null = null;
  for (const grade of grades) {
    lastReviewedAt = state.dueAt;
    state = applyReview(state, grade, state.dueAt);
  }
  return { ...state, lastReviewedAt, lastGrade: grades.at(-1) ?? null };
}

/** A line under one word and a ring around another. */
function addInk(rows: LessonRows, lessonId: string, authorId: string, createdAt: number): void {
  const underline: InkPoint[] = Array.from({ length: 20 }, (_, step) => [
    step * 0.18,
    1 + Math.sin(step / 2) * 0.05,
    0.5,
  ]);
  const ring: InkPoint[] = Array.from({ length: 32 }, (_, step) => {
    const angle = (step / 30) * 2 * Math.PI;
    return [1.4 + Math.cos(angle) * 1.8, 0.5 + Math.sin(angle) * 0.7, 0.6];
  });

  const mark = { lessonId, authorId, createdAt };
  rows.inkStrokes.push(
    {
      ...mark,
      ...rangeOf(rows, lessonId, "dangerous"),
      id: "underline",
      type: "word-choice",
      points: JSON.stringify(underline),
    },
    {
      ...mark,
      ...rangeOf(rows, lessonId, "hours"),
      id: "ring",
      type: "grammar",
      points: JSON.stringify(ring),
    },
  );
}

/** One take for each way scoring can go, on cards and on the reading. */
function addTakes(rows: LessonRows, lessonId: string, studentId: string, startedAt: number): void {
  const take = (id: string, minutes: number) => ({
    id,
    audioKey: TAKE_KEY,
    audioType: "audio/wav",
    recordedBy: studentId,
    durationMs: 1900,
    createdAt: startedAt + minutes * MINUTE_MS,
  });
  const scored = (score: number) => ({
    scoreStatus: "complete" as const,
    score,
    scoredAt: startedAt + HOUR_MS,
  });
  const library = { cardId: `${lessonId}-note-3-card`, expectedText: "library" };
  const missedR = { word: "library", expected: "ɹ", heard: null, confidence: 0.91 };
  const missedI = { word: "library", expected: "aɪ", heard: "i", confidence: 0.74 };

  rows.takes.push(
    { ...take("poor", 60), ...library, ...scored(0.48), misses: [missedR, missedI] },
    { ...take("good", 62), ...library, ...scored(0.93), misses: [] },
    {
      ...take("failed", 64),
      cardId: `${lessonId}-note-0-card`,
      expectedText: "I worked on",
      scoreStatus: "failed",
      error: "The scorer did not answer",
    },
    {
      ...take("reading", 66),
      ...scored(0.81),
      agendaItemId: `${lessonId}-reading`,
      expectedText:
        "Peru has a long, dry coast. Cold water from the south brings fish, and the fish bring birds.",
      misses: [{ word: "birds", expected: "ɜ", heard: "i", confidence: 0.8 }],
    },
    { ...take("topic", 68), agendaItemId: `${lessonId}-topic-0` },
  );
}

/** An answer with feedback and one that waits for it. */
function addSegments(rows: LessonRows, lessonId: string, tutorId: string, createdAt: number): void {
  const answer = (id: string, question: number, startOrd: number, endOrd: number) => ({
    id,
    lessonId,
    questionId: `question-${question}`,
    startLineId: lineId(lessonId, startOrd),
    endLineId: lineId(lessonId, endOrd),
    startOrd,
    endOrd,
    createdBy: tutorId,
    createdAt,
  });
  rows.segments.push(
    {
      ...answer("disagreement", 0, 2, 15),
      rubric: {
        structure: { rating: "strong", note: "Situation, action and result, in that order." },
        conciseness: { rating: "developing", note: "The long sentence about the migration hides the point." },
        tradeoffs: { rating: "strong" },
        vocabulary: { rating: "needs-work", note: "Reads, not lectures. Risky, not dangerous." },
      },
      rubricAuthorId: tutorId,
      rubricUpdatedAt: createdAt + HOUR_MS,
    },
    answer("shortener", 1, 16, 21),
  );
}

function addAnalysis(rows: LessonRows, lessonId: string, tutorId: string, startedAt: number): void {
  rows.runs.push({
    id: "analysis",
    lessonId,
    requestedBy: tutorId,
    requestedAt: startedAt + HOUR_MS,
    status: "complete",
    wordsRead: 251,
    suggestionsCreated: 2,
    wordsKey: WORDS_KEY,
    completedAt: startedAt + HOUR_MS + 4 * MINUTE_MS,
  });
  ["discussion", "requests"].forEach((word, index) =>
    rows.suggestions.push({
      ...rangeOf(rows, lessonId, word),
      id: `suggestion-${index}`,
      lessonId,
      runId: "analysis",
      note: `"${word}" was not clear`,
      confidence: 0.2 + index / 10,
      status: "pending",
      createdAt: startedAt + HOUR_MS + index,
    }),
  );
}
