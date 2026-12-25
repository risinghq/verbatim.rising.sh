import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { ANNOTATION_TYPES, type AnnotationType, type AnnotationView } from "../shared/notes";
import { addNote } from "../data/study";
import { createTask } from "../lib/data";
import { NOTE_TYPES, type Tone } from "../lib/labels";
import { splitByRanges, type TextRange } from "../lib/textRange";
import { Button } from "../ui/Button";
import { RadioChip } from "../ui/Chip";
import { ErrorText } from "../ui/ErrorText";
import { CorrectionField, notedText, proposedWording } from "./Correction";
import { SyllablesField } from "./Syllables";
import styles from "./Notes.module.css";

/** The line a note is being written for, and the words it covers; null covers the whole line. */
export type Composer = {
  lineId: string;
  range: TextRange | null;
  /** Opens the composer with this type and wording proposed, as the reading tab does for a sentence. */
  type?: AnnotationType;
  correction?: string;
};

export type Highlight = TextRange & { tone: Tone | "suggested" };

type NotedLine = { id: string; text: string };

/** The words each note on this line marks, coloured by the note's type. */
export const noteHighlights = (annotations: readonly AnnotationView[], lineId: string): Highlight[] =>
  annotations
    .filter((note) => note.lineId === lineId && note.charStart !== null && note.charEnd !== null)
    .map((note) => ({
      start: note.charStart ?? 0,
      end: note.charEnd ?? 0,
      tone: NOTE_TYPES[note.type].tone,
    }));

type Piece = { text: string; tone: Highlight["tone"] | null };

const samePieces = (a: Piece[], b: Piece[]) =>
  a.length === b.length &&
  a.every((piece, index) => piece.text === b[index]?.text && piece.tone === b[index]?.tone);

/** A line's words with its highlights; `data-line` is what selection and ink placement find. */
export function LineText(props: { line: NotedLine; highlights: Highlight[] }) {
  // A poll that changes nothing here must not replace the text nodes: that would drop a selection.
  const pieces = createMemo(
    () =>
      splitByRanges(props.line.text, props.highlights).map((piece): Piece => {
        // A note covers a suggestion on the same words.
        const top = piece.covering.find((item) => item.tone !== "suggested") ?? piece.covering[0];
        return { text: piece.text, tone: top?.tone ?? null };
      }),
    { equals: samePieces },
  );
  return (
    <p class={styles.text} data-line={props.line.id}>
      <For each={pieces()} keyed={false}>
        {(piece) => (
          <>
            {piece().tone === null ? (
              piece().text
            ) : piece().tone === "suggested" ? (
              <mark class={styles.suggested}>{piece().text}</mark>
            ) : (
              <mark data-tone={piece().tone ?? undefined}>{piece().text}</mark>
            )}
          </>
        )}
      </For>
    </p>
  );
}

export function NoteComposer(props: {
  lessonId: string;
  line: NotedLine;
  composer: Composer;
  onClose: () => void;
  reload: () => void;
  class?: JSX.ClassValue;
}) {
  const noted = createMemo(() => notedText(props.line, props.composer.range));
  const [type, setType] = createSignal<AnnotationType>(() => props.composer.type ?? "pronunciation");
  const [note, setNote] = createSignal("");
  const [wording, setWording] = createSignal(() => props.composer.correction ?? noted());
  const [syllables, setSyllables] = createSignal("");
  const saving = createTask();
  let form!: HTMLFormElement;
  let noteField!: HTMLTextAreaElement;
  // A focused field on a phone opens the keyboard over the line being noted.
  onSettled(() => {
    if (matchMedia("(pointer: fine)").matches) noteField.focus();
    form.scrollIntoView({ block: "nearest" });
  });

  const save = () => {
    const { range } = props.composer;
    const input = {
      lineId: props.line.id,
      type: type(),
      note: note().trim(),
      correction: proposedWording(wording(), noted()),
      syllables: type() === "pronunciation" ? syllables() : null,
      ...(range ? { charStart: range.start, charEnd: range.end } : {}),
    };
    void saving.run(
      () => addNote(props.lessonId, input),
      () => {
        props.reload();
        props.onClose();
      },
    );
  };

  return (
    <form
      ref={form}
      class={["stack-sm", styles.composer, props.class]}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <p class="muted">{props.composer.range ? `Noting “${noted()}”` : "Noting the whole line"}</p>
      <div class="row wrap" role="radiogroup" aria-label="Note type">
        <For each={ANNOTATION_TYPES}>
          {(option) => (
            <RadioChip
              tone={NOTE_TYPES[option].tone}
              checked={type() === option}
              title={NOTE_TYPES[option].hint}
              onClick={() => setType(option)}
            >
              {NOTE_TYPES[option].label}
            </RadioChip>
          )}
        </For>
      </div>
      <textarea
        data-slot="textarea"
        ref={noteField}
        rows={2}
        placeholder="What to work on (optional)"
        value={note()}
        onInput={(event) => setNote(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") props.onClose();
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) save();
        }}
      />
      <Show when={type() === "pronunciation"}>
        <SyllablesField value={syllables()} tone={NOTE_TYPES.pronunciation.tone} onInput={setSyllables} />
      </Show>
      <CorrectionField noted={noted()} value={wording()} onInput={setWording} />
      <ErrorText>{saving.error()}</ErrorText>
      <div class="row">
        <Button type="submit" variant="primary" disabled={saving.busy()}>
          Save note
        </Button>
        <Button variant="quiet" onClick={() => props.onClose()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
