import { For, Show } from "solid-js";
import { Textarea } from "@risinghq/ui/solid/field";
import { MAX_CORRECTION_LENGTH, type AnnotationView } from "../shared/notes";
import { wordDiff } from "../lib/wordDiff";
import { Field } from "../ui/Field";
import styles from "./Correction.module.css";

/** The words a note covers: its range, or the whole line. */
export const notedText = (line: { text: string }, range: { start: number; end: number } | null) =>
  range ? line.text.slice(range.start, range.end) : line.text;

export const noteRange = (note: AnnotationView) =>
  note.charStart !== null && note.charEnd !== null ? { start: note.charStart, end: note.charEnd } : null;

/** A correction only exists when the tutor changed the words; blank or unchanged proposes none. */
export function proposedWording(value: string, noted: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" || trimmed === noted.trim() ? null : trimmed;
}

/** The "Better wording" field, prefilled with the noted words, with a live diff once it changes. */
export function CorrectionField(props: { noted: string; value: string; onInput: (value: string) => void }) {
  return (
    <div class="stack-sm">
      <Field label="Better wording">
        <Textarea
          rows={2}
          maxlength={MAX_CORRECTION_LENGTH}
          value={props.value}
          onValueChange={(value) => props.onInput(value)}
        />
      </Field>
      <Show
        when={proposedWording(props.value, props.noted)}
        fallback={
          <span class="muted">
            Rewrite the words to propose a change. Left as is, the note proposes none.
          </span>
        }
      >
        {(proposed) => <WordDiff from={props.noted} to={proposed()} />}
      </Show>
    </div>
  );
}

export function WordDiff(props: { from: string; to: string }) {
  return (
    <span class={styles.diff}>
      <For each={wordDiff(props.from, props.to)} keyed={false}>
        {(piece) => (
          <>
            {piece().kind === "added" ? (
              <ins>{piece().text}</ins>
            ) : piece().kind === "removed" ? (
              <del>{piece().text}</del>
            ) : (
              piece().text
            )}
          </>
        )}
      </For>
    </span>
  );
}
