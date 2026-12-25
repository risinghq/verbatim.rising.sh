import { createMemo, Show } from "solid-js";
import type { Review } from "../shared/review";
import { Empty } from "../ui/Empty";
import { LessonAnkiExport } from "./LessonAnkiExport";
import { NoteList } from "./NoteList";

export function NotesPanel(props: { review: Review; onJump: (lineId: string) => void; reload: () => void }) {
  const lines = createMemo(() => new Map(props.review.lines.map((line) => [line.id, line])));
  const notes = createMemo(() => {
    const byId = lines();
    return props.review.annotations.toSorted(
      (a, b) =>
        (byId.get(a.lineId)?.order ?? 0) - (byId.get(b.lineId)?.order ?? 0) ||
        (a.charStart ?? -1) - (b.charStart ?? -1),
    );
  });

  return (
    <Show
      when={notes().length > 0}
      fallback={
        <Empty title="No notes yet">
          <Show when={!props.review.lesson.readOnly && props.review.lines.length > 0}>
            <p class="muted">Select words in the transcript to note what to practise.</p>
          </Show>
        </Empty>
      }
    >
      <div class="stack-sm">
        <NoteList
          notes={notes()}
          lesson={props.review.lesson}
          lines={lines()}
          onJump={props.onJump}
          reload={props.reload}
        />
        <LessonAnkiExport lessonId={props.review.lesson.id} title={props.review.lesson.title} />
      </div>
    </Show>
  );
}
