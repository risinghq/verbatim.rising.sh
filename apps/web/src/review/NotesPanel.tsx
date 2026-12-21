import { createMemo, createSignal, For, Show } from "solid-js";
import {
  ANNOTATION_TYPES,
  type AnnotationType,
  type AnnotationView,
  formatSyllables,
  type LineView,
  parseSyllables,
  type Review,
} from "@verbatim/contract";
import { deck, editNote, removeNote } from "../data/study";
import { createTask } from "../lib/data";
import { downloadBlob } from "../lib/download";
import { NOTE_TYPES } from "../lib/labels";
import { Badge, Empty, ErrorText, MarkedLine } from "../ui";
import { CorrectionField, noteRange, notedText, proposedWording, WordDiff } from "./Correction";
import { ModelPlayer, ModelTakeActions } from "./ModelTake";
import { SyllableMarks, SyllablesField } from "./Syllables";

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
          <p class="muted">Select words in the transcript, or press n on a line, to note what to practise.</p>
        </Empty>
      }
    >
      <div class="stack-sm">
        <ul class="list">
          <For each={notes()} keyed={(note) => note.id}>
            {(note) => (
              <NoteRow
                note={note()}
                line={lines().get(note().lineId)}
                onJump={props.onJump}
                reload={props.reload}
              />
            )}
          </For>
        </ul>
        <LessonAnkiExport lessonId={props.review.lesson.id} title={props.review.lesson.title} />
      </div>
    </Show>
  );
}

async function buildLessonDeck(lessonId: string) {
  const [{ cards }, { buildAnkiApkg }] = await Promise.all([deck(lessonId), import("../anki/apkg")]);
  return buildAnkiApkg(cards, { groupByLesson: true, includeAudio: true });
}

function LessonAnkiExport(props: { lessonId: string; title: string | null }) {
  const task = createTask();
  const fileName = () => {
    const slug = (props.title ?? props.lessonId.slice(0, 8))
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, "-")
      .replaceAll(/^-|-$/gu, "");
    return `verbatim-${slug || "lesson"}.apkg`;
  };

  return (
    <div class="stack-sm">
      <div class="row wrap">
        <button
          type="button"
          class="button small"
          disabled={task.busy()}
          onClick={() =>
            void task.run(
              () => buildLessonDeck(props.lessonId),
              ({ blob }) => downloadBlob(blob, fileName()),
            )
          }
        >
          {task.busy() ? "Building .apkg…" : "Export lesson to Anki (.apkg)"}
        </button>
      </div>
      <ErrorText>{task.error()}</ErrorText>
    </div>
  );
}

export function NoteRow(props: {
  note: AnnotationView;
  line: LineView | undefined;
  onJump: (lineId: string) => void;
  reload: () => void;
}) {
  const [editing, setEditing] = createSignal(false);
  const removing = createTask();
  const label = () => NOTE_TYPES[props.note.type];
  const remove = () => {
    if (window.confirm("Delete this note? Its review card goes with it."))
      void removing.run(() => removeNote(props.note.id), props.reload);
  };
  const saved = () => {
    setEditing(false);
    props.reload();
  };

  return (
    <li class="note stack-sm">
      <div class="row wrap">
        <Badge tone={label().tone} title={label().hint}>
          {label().label}
        </Badge>
        <span class="muted">
          {props.note.source === "auto" ? "Confirmed suggestion" : (props.note.authorName ?? "")}
        </span>
      </div>
      <Show when={props.line}>
        {(line) => (
          <button type="button" class="quote" onClick={() => props.onJump(line().id)}>
            <MarkedLine text={line().text} start={props.note.charStart} end={props.note.charEnd} />
          </button>
        )}
      </Show>
      <Show
        when={editing()}
        fallback={
          <>
            <Show when={props.note.syllables}>
              {(syllables) => (
                <p>
                  <span class="muted">Syllables: </span>
                  <SyllableMarks value={syllables()} tone={label().tone} />
                </p>
              )}
            </Show>
            <Show when={props.note.correction}>
              {(correction) => (
                <p>
                  <span class="muted">Better: </span>
                  <Show when={props.line} fallback={correction()}>
                    {(line) => <WordDiff from={notedText(line(), noteRange(props.note))} to={correction()} />}
                  </Show>
                </p>
              )}
            </Show>
            <Show when={props.note.note}>
              <p>{props.note.note}</p>
            </Show>
            <ModelPlayer note={props.note} />
            <Show when={props.note.isOwn}>
              <ModelTakeActions
                note={props.note}
                reload={props.reload}
                edit={
                  <button type="button" class="button quiet small" onClick={() => setEditing(true)}>
                    Edit
                  </button>
                }
                remove={
                  <button
                    type="button"
                    class="button quiet small danger"
                    disabled={removing.busy()}
                    onClick={remove}
                  >
                    Delete
                  </button>
                }
              />
            </Show>
            <ErrorText>{removing.error()}</ErrorText>
          </>
        }
      >
        <NoteForm note={props.note} line={props.line} onSaved={saved} onCancel={() => setEditing(false)} />
      </Show>
    </li>
  );
}

function NoteForm(props: {
  note: AnnotationView;
  line: LineView | undefined;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const noted = () => (props.line ? notedText(props.line, noteRange(props.note)) : "");
  const [type, setType] = createSignal<AnnotationType>(() => props.note.type);
  const [text, setText] = createSignal(() => props.note.note);
  const [wording, setWording] = createSignal(() => props.note.correction ?? noted());
  const [syllables, setSyllables] = createSignal(() =>
    props.note.syllables ? formatSyllables(parseSyllables(props.note.syllables), "-") : "",
  );
  const saving = createTask();
  const save = () =>
    saving.run(
      () =>
        editNote(props.note.id, {
          type: type(),
          note: text().trim(),
          syllables: type() === "pronunciation" ? syllables() : null,
          ...(props.line ? { correction: proposedWording(wording(), noted()) } : {}),
        }),
      props.onSaved,
    );

  return (
    <>
      <div class="stack-sm">
        <select
          class="input"
          value={type()}
          onChange={(event) => setType(event.currentTarget.value as AnnotationType)}
        >
          <For each={ANNOTATION_TYPES}>
            {(option) => <option value={option}>{NOTE_TYPES[option].label}</option>}
          </For>
        </select>
        <textarea
          class="input"
          rows={2}
          value={text()}
          onInput={(event) => setText(event.currentTarget.value)}
        />
        <Show when={type() === "pronunciation"}>
          <SyllablesField value={syllables()} tone={NOTE_TYPES.pronunciation.tone} onInput={setSyllables} />
        </Show>
        <Show when={props.line}>
          <CorrectionField noted={noted()} value={wording()} onInput={setWording} />
        </Show>
        <div class="row">
          <button type="button" class="button primary" disabled={saving.busy()} onClick={() => void save()}>
            Save
          </button>
          <button type="button" class="button quiet" onClick={() => props.onCancel()}>
            Cancel
          </button>
        </div>
      </div>
      <ErrorText>{saving.error()}</ErrorText>
    </>
  );
}
