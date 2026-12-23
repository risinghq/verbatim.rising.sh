import type { AgendaItemView } from "./agenda";
import type { RunView, SuggestionView } from "./analysis";
import type { InkStrokeView } from "./ink";
import type { SegmentView } from "./interview";
import type { LessonStatus, AudioRef, LineView } from "./lesson";
import type { AnnotationView } from "./notes";
import type { Role } from "./people";
import type { TurnView } from "./room";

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
  turns: (TurnView & {
    /** The lines said in it, in transcript order. */
    lineIds: string[];
  })[];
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
