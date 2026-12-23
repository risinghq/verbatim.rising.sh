import { desc, eq } from "drizzle-orm";
import type { RunView, SuggestionView } from "../../shared/analysis";
import type { AnnotationType } from "../../shared/notes";
import type { Review } from "../../shared/review";
import { tutorLesson } from "../people/access";
import { insertAnnotation, normalizeNote, normalizeRange } from "./annotations";
import { batch, type Db } from "../db/client";
import { runs, suggestions } from "../db/schema";
import { conflict, notFound } from "../errors";
import { lessonLine } from "../transcript/lines";
import type { User } from "../people/users";

const runView = (run: typeof runs.$inferSelect): RunView => ({
  id: run.id,
  status: run.status,
  requestedAt: run.requestedAt,
  completedAt: run.completedAt,
  error: run.error,
  wordsRead: run.wordsRead,
  suggestionsCreated: run.suggestionsCreated,
});

const suggestionView = (row: typeof suggestions.$inferSelect): SuggestionView => ({
  id: row.id,
  lineId: row.lineId,
  note: row.note,
  charStart: row.charStart,
  charEnd: row.charEnd,
  confidence: row.confidence,
  createdAt: row.createdAt,
});

/** The lesson's latest analysis, and the suggestions of every one, least clear word first. */
export async function analysisOf(db: Db, lessonId: string): Promise<NonNullable<Review["analysis"]>> {
  const [run, rows] = await Promise.all([
    db.select().from(runs).where(eq(runs.lessonId, lessonId)).orderBy(desc(runs.requestedAt)).limit(1).get(),
    db.select().from(suggestions).where(eq(suggestions.lessonId, lessonId)),
  ]);
  return {
    run: run === undefined ? null : runView(run),
    suggestions: rows
      .filter((row) => row.status === "pending")
      .toSorted((a, b) => (a.confidence ?? 1) - (b.confidence ?? 1))
      .map(suggestionView),
    confirmedCount: rows.filter((row) => row.status === "confirmed").length,
    dismissedCount: rows.filter((row) => row.status === "dismissed").length,
  };
}

async function pendingSuggestion(db: Db, user: User, suggestionId: string) {
  const suggestion = await db.select().from(suggestions).where(eq(suggestions.id, suggestionId)).get();
  if (!suggestion) throw notFound("Suggestion not found");
  const lesson = await tutorLesson(db, user, suggestion.lessonId);
  if (suggestion.status !== "pending") throw conflict("That suggestion has already been dealt with");
  return { suggestion, lesson };
}

/** Turns a suggestion into a note on the student's queue. The tutor may reword and retype it. */
export async function confirmSuggestion(
  db: Db,
  user: User,
  suggestionId: string,
  input: { note?: string; type?: AnnotationType },
): Promise<{ id: string }> {
  const { suggestion, lesson } = await pendingSuggestion(db, user, suggestionId);
  const line = await lessonLine(db, lesson, suggestion.lineId);

  const now = Date.now();
  const { id, statements } = insertAnnotation(
    db,
    {
      lesson,
      line,
      type: input.type ?? "pronunciation",
      note: normalizeNote(input.note ?? suggestion.note),
      range: normalizeRange(line.text, suggestion.charStart, suggestion.charEnd),
      // The confirming tutor owns the note.
      authorId: user.id,
      source: "auto",
    },
    now,
  );
  await batch(db, [
    ...statements,
    db
      .update(suggestions)
      .set({ status: "confirmed", annotationId: id, reviewedBy: user.id, reviewedAt: now })
      .where(eq(suggestions.id, suggestion.id)),
  ]);
  return { id };
}

/** A dismissed suggestion stays, so a rerun does not propose the same span. */
export async function dismissSuggestion(db: Db, user: User, suggestionId: string): Promise<void> {
  const { suggestion } = await pendingSuggestion(db, user, suggestionId);
  await db
    .update(suggestions)
    .set({ status: "dismissed", reviewedBy: user.id, reviewedAt: Date.now() })
    .where(eq(suggestions.id, suggestion.id));
}
