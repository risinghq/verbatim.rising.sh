import type { AgendaKind } from "./agenda";
import type { LessonStatus } from "./lesson";
import type { AnnotationType } from "./notes";
import type { Role } from "./people";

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
