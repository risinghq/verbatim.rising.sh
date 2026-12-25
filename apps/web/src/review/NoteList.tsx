import { For } from "solid-js";
import type { LineView } from "../shared/lesson";
import type { AnnotationView } from "../shared/notes";
import type { Review } from "../shared/review";
import { List } from "../ui/List";
import { NoteRow } from "./NoteRow";

/** Notes in the order of the talk. Those on one line quote it once. */
export function NoteList(props: {
  notes: AnnotationView[];
  lesson: Review["lesson"];
  lines: Map<string, LineView>;
  onJump: (lineId: string) => void;
  reload: () => void;
}) {
  return (
    <List>
      <For each={props.notes} keyed={(note) => note.id}>
        {(note, index) => (
          <NoteRow
            note={note()}
            lesson={props.lesson}
            line={props.lines.get(note().lineId)}
            sameLine={props.notes[index() - 1]?.lineId === note().lineId}
            onJump={props.onJump}
            reload={props.reload}
          />
        )}
      </For>
    </List>
  );
}
