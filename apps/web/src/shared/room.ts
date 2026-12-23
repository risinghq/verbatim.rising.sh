import type { AgendaItemView } from "./agenda";
import type { InkStrokeView } from "./ink";
import type { QuestionView, SegmentView } from "./interview";
import type { AnnotationType, AnnotationView } from "./notes";
import type { Role } from "./people";

/** What a guest sees beside the call: whether it is being recorded, and the question being answered. */
export type GuestRoom = { open: boolean; recording: boolean; question: string | null };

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
