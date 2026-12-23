import { sql } from "drizzle-orm";
import { check, index, integer, real, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { AgendaKind } from "../../shared/agenda";
import type { RunStatus, SuggestionStatus } from "../../shared/analysis";
import type { Difficulty, Rubric, Topic } from "../../shared/interview";
import type { LessonStatus } from "../../shared/lesson";
import type { AnnotationSource, AnnotationType } from "../../shared/notes";
import type { Role } from "../../shared/people";
import type { ScoredWord, ScoreStatus } from "../../shared/takes";

// Times are Unix milliseconds unless a comment says otherwise.

/** A person who signs in with the Google account that has their email. */
export const users = sqliteTable(
  "users",
  {
    id: text().primaryKey(),
    email: text().notNull().unique(),
    name: text().notNull(),
    sessionVersion: integer("session_version").notNull().default(0),
    /** Chosen once, at onboarding. */
    role: text().$type<Role>(),
    /** Set on both people of a pair, each pointing at the other. */
    partnerId: text("partner_id"),
    /**
     * When the person first entered a lesson room after reading that it records
     * them. Entering is the agreement, so null means the room shows the notice.
     */
    roomNoticeAt: integer("room_notice_at"),
    /** Cleared when someone redeems it. */
    inviteCode: text("invite_code").unique(),
    /** The Google profile photo URL, refreshed at each sign-in. */
    picture: text(),
    /**
     * Set when the person deleted their account. The row stays as a nameless
     * stand-in so the lessons their partner keeps still name a tutor and a student.
     */
    deletedAt: integer("deleted_at"),
  },
  (table) => [check("email_lowercase", sql`${table.email} = lower(${table.email})`)],
);

export const lessons = sqliteTable(
  "lessons",
  {
    id: text().primaryKey(),
    tutorId: text("tutor_id")
      .notNull()
      .references(() => users.id),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id),
    title: text(),
    /** For a planned lesson, when it was planned; overwritten when the call starts. */
    startedAt: integer("started_at").notNull(),
    endedAt: integer("ended_at"),
    status: text().$type<LessonStatus>().notNull(),
    /** The R2 key of the lesson recording. */
    audioKey: text("audio_key"),
    audioType: text("audio_type"),
    audioDurationMs: integer("audio_duration_ms"),
    /** Milliseconds from the lesson start to the first recorded sample. */
    audioOffsetMs: integer("audio_offset_ms"),
    /** The RealtimeKit meeting a room lesson runs in. */
    meetingId: text("meeting_id"),
    /** The RealtimeKit track recording of a room lesson: one audio file per participant. */
    recordingId: text("recording_id"),
    /** The RealtimeKit composite recording of a room lesson: everyone mixed into one audio file. */
    mixRecordingId: text("mix_recording_id"),
    /**
     * The Google Meet or Zoom call a lesson runs in. Such a lesson has no
     * RealtimeKit meeting: its live lines are its transcript.
     */
    meetUrl: text("meet_url"),
    /** The secret in the link that lets a guest into the room. It works while the room is open. */
    guestCode: text("guest_code"),
  },
  (table) => [
    index("lessons_tutor").on(table.tutorId, table.startedAt),
    index("lessons_student").on(table.studentId, table.startedAt),
    uniqueIndex("lessons_guest_code").on(table.guestCode),
  ],
);

/** Someone who joined a lesson's room by link, without an account. Their id is a speaker id. */
export const guests = sqliteTable(
  "guests",
  {
    id: text("id").primaryKey(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    joinedAt: integer("joined_at").notNull(),
  },
  (table) => [index("guests_lesson").on(table.lessonId)],
);

/** What a pair means to cover in a lesson: a topic to talk about or a passage to read aloud. */
export const agendaItems = sqliteTable(
  "agenda_items",
  {
    id: text().primaryKey(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    kind: text().$type<AgendaKind>().notNull(),
    text: text().notNull(),
    body: text(),
    /**
     * The bank question this topic copied. `removeQuestion` clears it, and the
     * topic keeps its text. No foreign key: drizzle-kit drops `on delete` from
     * an added column.
     */
    questionId: text("question_id"),
    /**
     * The review card this topic drills. When the card is gone the topic keeps
     * its text. No foreign key, for the reason above.
     */
    cardId: text("card_id"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("agenda_items_lesson").on(table.lessonId)],
);

/** The time the pair spent on one agenda item in the room. A lesson has at most one open turn. */
export const turns = sqliteTable(
  "turns",
  {
    id: text().primaryKey(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    agendaItemId: text("agenda_item_id")
      .notNull()
      .references(() => agendaItems.id, { onDelete: "cascade" }),
    startedBy: text("started_by")
      .notNull()
      .references(() => users.id),
    startedAt: integer("started_at").notNull(),
    endedAt: integer("ended_at"),
  },
  (table) => [
    index("turns_lesson").on(table.lessonId, table.startedAt),
    uniqueIndex("turns_one_open")
      .on(table.lessonId)
      .where(sql`${table.endedAt} is null`),
  ],
);

/**
 * One transcript line, as Whisper heard it on one person's track. Lines are
 * never edited, so annotation ranges stay valid.
 */
export const lines = sqliteTable(
  "lines",
  {
    id: text().primaryKey(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    speakerId: text("speaker_id"),
    speakerLabel: text("speaker_label"),
    text: text().notNull(),
    startMs: integer("start_ms").notNull(),
    endMs: integer("end_ms").notNull(),
    /** The line's place in the transcript. */
    ord: integer().notNull(),
  },
  (table) => [unique("lines_lesson_ord").on(table.lessonId, table.ord)],
);

/** One person's audio in a room lesson. Its words are that person's lines. */
export const lessonTracks = sqliteTable(
  "lesson_tracks",
  {
    id: text().primaryKey(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    /** Null when the track's participant matched no member of the lesson. */
    speakerId: text("speaker_id"),
    audioKey: text("audio_key").notNull(),
    /** Where the track starts, in milliseconds after the lesson started. */
    offsetMs: integer("offset_ms").notNull(),
  },
  (table) => [index("lesson_tracks_lesson").on(table.lessonId)],
);

export const annotations = sqliteTable(
  "annotations",
  {
    id: text().primaryKey(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    lineId: text("line_id")
      .notNull()
      .references(() => lines.id, { onDelete: "cascade" }),
    type: text().$type<AnnotationType>().notNull(),
    note: text().notNull(),
    correction: text(),
    /** A pronunciation note's syllables in the contract's stored form, such as "li·ˈbrar·y". */
    syllables: text(),
    /** Both null for a note on the whole line. */
    charStart: integer("char_start"),
    charEnd: integer("char_end"),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    source: text().$type<AnnotationSource>().notNull(),
    createdAt: integer("created_at").notNull(),
    /** The author's recording of how to say it; both are null without one. */
    modelAudioKey: text("model_audio_key"),
    modelDurationMs: integer("model_duration_ms"),
  },
  (table) => [index("annotations_lesson").on(table.lessonId)],
);

/** A freehand mark drawn over the transcript, anchored to one word so it follows that word when the text reflows. */
export const inkStrokes = sqliteTable(
  "ink_strokes",
  {
    id: text().primaryKey(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    lineId: text("line_id")
      .notNull()
      .references(() => lines.id, { onDelete: "cascade" }),
    /** The anchor word's character range in the line text. */
    charStart: integer("char_start").notNull(),
    charEnd: integer("char_end").notNull(),
    /** Sets the colour, so a mark reads like a note of that type. */
    type: text().$type<AnnotationType>().notNull(),
    /** JSON of the contract's InkPoint list. */
    points: text().notNull(),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("ink_strokes_lesson").on(table.lessonId)],
);

/** The SM-2 state of one annotation, studied by the lesson's student. */
export const cards = sqliteTable(
  "cards",
  {
    id: text().primaryKey(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    annotationId: text("annotation_id")
      .notNull()
      .unique()
      .references(() => annotations.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id),
    dueAt: integer("due_at").notNull(),
    /** Days. */
    interval: integer().notNull(),
    ease: real().notNull(),
    repetitions: integer().notNull(),
    lapses: integer().notNull(),
    lastReviewedAt: integer("last_reviewed_at"),
    lastGrade: integer("last_grade"),
  },
  (table) => [index("cards_student_due").on(table.studentId, table.dueAt)],
);

/**
 * A recording of the student saying one thing: the phrase on a card, or an
 * agenda item practised at home. It holds the OpenPronounce reading of it.
 */
export const takes = sqliteTable(
  "takes",
  {
    id: text().primaryKey(),
    cardId: text("card_id").references(() => cards.id, { onDelete: "cascade" }),
    agendaItemId: text("agenda_item_id").references(() => agendaItems.id, { onDelete: "cascade" }),
    /** What the take should say, as it read when the take was saved; null for free speech. */
    expectedText: text("expected_text"),
    audioKey: text("audio_key").notNull(),
    audioType: text("audio_type").notNull(),
    recordedBy: text("recorded_by")
      .notNull()
      .references(() => users.id),
    durationMs: integer("duration_ms").notNull(),
    createdAt: integer("created_at").notNull(),
    /** Null when the take is not scored. */
    scoreStatus: text("score_status").$type<ScoreStatus>(),
    score: real(),
    transcript: text(),
    words: text({ mode: "json" }).$type<ScoredWord[]>(),
    error: text(),
    scoredAt: integer("scored_at"),
  },
  (table) => [
    index("takes_card").on(table.cardId),
    index("takes_item").on(table.agendaItemId),
    check("takes_one_target", sql`(${table.cardId} is null) <> (${table.agendaItemId} is null)`),
  ],
);

/** Copied into `takes` and no longer read. The next migration drops it, `retry_scores` and `practice_takes`. */
export const retries = sqliteTable(
  "retries",
  {
    id: text().primaryKey(),
    cardId: text("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    audioKey: text("audio_key").notNull(),
    audioType: text("audio_type").notNull(),
    recordedBy: text("recorded_by")
      .notNull()
      .references(() => users.id),
    durationMs: integer("duration_ms").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("retries_card").on(table.cardId)],
);

export const retryScores = sqliteTable("retry_scores", {
  retryId: text("retry_id")
    .primaryKey()
    .references(() => retries.id, { onDelete: "cascade" }),
  expectedText: text("expected_text").notNull(),
  status: text().$type<ScoreStatus>().notNull(),
  score: real(),
  transcript: text(),
  words: text({ mode: "json" }).$type<ScoredWord[]>(),
  error: text(),
  createdAt: integer("created_at").notNull(),
  completedAt: integer("completed_at"),
});

export const practiceTakes = sqliteTable(
  "practice_takes",
  {
    id: text().primaryKey(),
    agendaItemId: text("agenda_item_id")
      .notNull()
      .references(() => agendaItems.id, { onDelete: "cascade" }),
    /** The reading part as it read when the take was saved; null for a topic. */
    expectedText: text("expected_text"),
    audioKey: text("audio_key").notNull(),
    audioType: text("audio_type").notNull(),
    recordedBy: text("recorded_by")
      .notNull()
      .references(() => users.id),
    durationMs: integer("duration_ms").notNull(),
    createdAt: integer("created_at").notNull(),
    /** Null when the take is not scored. */
    scoreStatus: text("score_status").$type<ScoreStatus>(),
    score: real(),
    transcript: text(),
    words: text({ mode: "json" }).$type<ScoredWord[]>(),
    error: text(),
    scoredAt: integer("scored_at"),
  },
  (table) => [index("practice_takes_item").on(table.agendaItemId)],
);

export const questions = sqliteTable("questions", {
  id: text().primaryKey(),
  topic: text().$type<Topic>().notNull(),
  difficulty: text().$type<Difficulty>().notNull(),
  prompt: text().notNull(),
  tags: text({ mode: "json" }).$type<string[]>().notNull(),
  createdBy: text("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** A run of transcript lines where the student answered one question. */
export const segments = sqliteTable(
  "segments",
  {
    id: text().primaryKey(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    // No cascade: a question cited by a lesson cannot be deleted.
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id),
    startLineId: text("start_line_id").notNull(),
    endLineId: text("end_line_id").notNull(),
    startOrd: integer("start_ord").notNull(),
    endOrd: integer("end_ord").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull(),
    /** Null until the tutor writes feedback. */
    rubric: text({ mode: "json" }).$type<Rubric>(),
    rubricAuthorId: text("rubric_author_id"),
    rubricUpdatedAt: integer("rubric_updated_at"),
  },
  (table) => [index("segments_lesson").on(table.lessonId), index("segments_question").on(table.questionId)],
);

/** One WhisperX pass over a lesson recording. */
export const runs = sqliteTable(
  "runs",
  {
    id: text().primaryKey(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    requestedBy: text("requested_by").notNull(),
    requestedAt: integer("requested_at").notNull(),
    status: text().$type<RunStatus>().notNull(),
    predictionId: text("prediction_id"),
    wordsRead: integer("words_read"),
    suggestionsCreated: integer("suggestions_created"),
    /** R2 key of the run's HeardWord[] JSON; null until complete or after the recording is replaced. */
    wordsKey: text("words_key"),
    error: text(),
    completedAt: integer("completed_at"),
  },
  (table) => [index("runs_lesson").on(table.lessonId)],
);

/** A word WhisperX flagged, waiting for the tutor to confirm or dismiss it. */
export const suggestions = sqliteTable(
  "suggestions",
  {
    id: text().primaryKey(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    lineId: text("line_id")
      .notNull()
      .references(() => lines.id, { onDelete: "cascade" }),
    note: text().notNull(),
    charStart: integer("char_start"),
    charEnd: integer("char_end"),
    confidence: real(),
    status: text().$type<SuggestionStatus>().notNull(),
    annotationId: text("annotation_id").references(() => annotations.id, { onDelete: "set null" }),
    reviewedBy: text("reviewed_by"),
    reviewedAt: integer("reviewed_at"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("suggestions_lesson").on(table.lessonId)],
);
