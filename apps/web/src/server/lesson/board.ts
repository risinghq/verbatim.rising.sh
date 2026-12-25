import type { EarlierTake, SessionBoard } from "../../shared/room";
import { liveLesson } from "../people/access";
import { agendaOf } from "./agenda";
import { annotationView, lessonAnnotations } from "../review/annotations";
import { drillCard, dueChoices } from "../study/cards";
import type { Db } from "../db/client";
import { lessonStrokes, strokeView } from "../review/ink";
import { lessonSegments, listQuestions, questionView, segmentView } from "../review/interview";
import { recentLines, turnLines } from "../transcript/lines";
import { lessonTurns, turnView, type Turn } from "./turns";
import type { User } from "../people/users";

/** Before the first turn, the board shows the last few lines said. */
const RECENT_LINES = 6;
/** Enough earlier takes to compare side by side without crowding the board. */
const EARLIER_TAKES = 3;

/** The takes on the last turn's agenda item before that turn, newest first. */
function takesBefore(turns: Turn[], focus: Turn | undefined): { turn: Turn; number: number }[] {
  return turns
    .filter((turn) => turn.agendaItemId === focus?.agendaItemId)
    .map((turn, index) => ({ turn, number: index + 1 }))
    .slice(0, -1)
    .slice(-EARLIER_TAKES)
    .toReversed();
}

/** What the room shows next to the call: the agenda, the turns so far, and the tutor's bank. */
export async function sessionBoard(db: Db, user: User, lessonId: string): Promise<SessionBoard> {
  const lesson = await liveLesson(db, user, lessonId);
  const isTutor = lesson.tutorId === user.id;
  const [agenda, turns, bank, due] = await Promise.all([
    agendaOf(db, user, lesson.id, true),
    lessonTurns(db, lesson.id),
    isTutor ? listQuestions(db, user) : [],
    isTutor ? dueChoices(db, lesson) : [],
  ]);

  // Starting a turn closes the open one, so the last turn is the open one when there is one.
  const focus = turns.at(-1);
  const drilled = agenda.find((item) => item.id === focus?.agendaItemId)?.cardId;
  const [current, earlier, notes, strokes, tagged, card] = await Promise.all([
    focus ? turnLines(db, lesson, focus) : recentLines(db, lesson, RECENT_LINES),
    Promise.all(
      takesBefore(turns, focus).map(async ({ turn, number }): Promise<EarlierTake> => ({
        turnId: turn.id,
        number,
        lines: await turnLines(db, lesson, turn),
      })),
    ),
    lessonAnnotations(db, lesson.id),
    lessonStrokes(db, lesson.id),
    lessonSegments(db, lesson.id),
    focus && drilled ? drillCard(db, drilled, focus, isTutor) : null,
  ]);

  // Earlier takes show their notes but take no ink and give no rubric answer.
  const shown = new Set(current.map((line) => line.id));
  const noted = new Set([...shown, ...earlier.flatMap((take) => take.lines.map((line) => line.id))]);
  const answer = tagged.find((row) => shown.has(row.segment.startLineId));
  return {
    agenda,
    turns: turns.map(turnView),
    lines: current,
    earlier,
    annotations: notes
      .filter((row) => noted.has(row.annotation.lineId))
      .map((row) => annotationView(row, true, user.id)),
    ink: strokes
      .filter((stroke) => shown.has(stroke.lineId))
      .map((stroke) => strokeView(stroke, true, user.id)),
    answer: answer ? segmentView(answer) : null,
    bank: bank.map(questionView),
    card,
    due,
    viewerRole: isTutor ? "tutor" : "student",
    ended: lesson.status !== "recording",
  };
}
