import { asc, eq, inArray } from "drizzle-orm";
import type { Review } from "../../shared/review";
import { isLive, ownLesson } from "../people/access";
import { agendaOf } from "../lesson/agenda";
import { annotationView, lessonAnnotations } from "./annotations";
import type { Db } from "../db/client";
import { lines, users } from "../db/schema";
import { lessonStrokes, strokeView } from "./ink";
import { lessonSegments, segmentView } from "./interview";
import { lineLanguage } from "../transcript/language";
import { lineIdsByTurn } from "../transcript/lines";
import { lessonAudio } from "../lesson/lessons";
import { heardWordsUrl } from "./scoring";
import { analysisOf } from "./suggestions";
import { lessonTurns, turnView } from "../lesson/turns";
import type { User } from "../people/users";

/** Everything the review page shows for one lesson. */
export async function getReview(db: Db, user: User, lessonId: string): Promise<Review> {
  const lesson = await ownLesson(db, user, lessonId);
  const isTutor = lesson.tutorId === user.id;
  const editable = isLive(lesson, user);

  const [people, transcript, notes, segments, strokes, turns, saidIn, agenda, wordsUrl, analysis] =
    await Promise.all([
      db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, [lesson.tutorId, lesson.studentId])),
      db.select().from(lines).where(eq(lines.lessonId, lesson.id)).orderBy(asc(lines.ord)),
      lessonAnnotations(db, lesson.id),
      lessonSegments(db, lesson.id),
      lessonStrokes(db, lesson.id),
      lessonTurns(db, lesson.id),
      lineIdsByTurn(db, lesson),
      agendaOf(db, user, lesson.id, editable),
      heardWordsUrl(db, lesson.id),
      isTutor ? analysisOf(db, lesson.id) : null,
    ]);
  const names = new Map(people.map((person) => [person.id, person.name]));

  return {
    lesson: {
      id: lesson.id,
      title: lesson.title,
      startedAt: lesson.startedAt,
      endedAt: lesson.endedAt,
      status: lesson.status,
      tutorId: lesson.tutorId,
      studentId: lesson.studentId,
      tutorName: names.get(lesson.tutorId) ?? null,
      studentName: names.get(lesson.studentId) ?? null,
      viewerId: user.id,
      viewerRole: isTutor ? "tutor" : "student",
      readOnly: !editable,
    },
    audio: lessonAudio(lesson),
    heardWordsUrl: wordsUrl,
    agenda,
    turns: turns.map((turn) => ({ ...turnView(turn), lineIds: saidIn.get(turn.id) ?? [] })),
    lines: transcript.map((line) => ({
      id: line.id,
      speakerId: line.speakerId,
      speakerLabel: line.speakerLabel,
      speakerName: (line.speakerId === null ? undefined : names.get(line.speakerId)) ?? line.speakerLabel,
      text: line.text,
      startMs: line.startMs,
      endMs: line.endMs,
      order: line.ord,
      language: lineLanguage(line.text),
    })),
    annotations: notes.map((row) => annotationView(row, editable, user.id)),
    ink: strokes.map((stroke) => strokeView(stroke, editable, user.id)),
    analysis,
    segments: segments.map(segmentView),
  };
}
