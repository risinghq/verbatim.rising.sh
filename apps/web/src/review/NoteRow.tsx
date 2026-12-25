import { createSignal, For, Show, untrack } from "solid-js";
import type { LineView } from "../shared/lesson";
import type { Review } from "../shared/review";
import {
  ANNOTATION_TYPES,
  type AnnotationType,
  type AnnotationView,
  formatSyllables,
  parseSyllables,
} from "../shared/notes";
import { editNote, removeNote } from "../data/study";
import { createTask } from "../lib/data";
import { NOTE_TYPES, studentAuthor } from "../lib/labels";
import { CorrectionField, noteRange, notedText, proposedWording, WordDiff } from "../marks/Correction";
import { ModelPlayer, ModelRecorder } from "../marks/ModelTake";
import { SyllableMarks, SyllablesField } from "../marks/Syllables";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import { ListItem } from "../ui/List";
import { Select } from "../ui/Select";
import { Quote } from "./Quote";

/** One note, which its author can edit in place. */
export function NoteRow(props: {
  note: AnnotationView;
  lesson: Review["lesson"];
  line: LineView | undefined;
  onJump: (lineId: string) => void;
  reload: () => void;
}) {
  const [editing, setEditing] = createSignal(false);
  const label = () => NOTE_TYPES[props.note.type];
  const saved = () => {
    setEditing(false);
    props.reload();
  };

  return (
    <ListItem>
      <div class="row wrap">
        <Badge tone={label().tone} title={label().hint}>
          {label().label}
        </Badge>
        <span class="muted">{studentAuthor(props.note.authorName, props.lesson)}</span>
        <Show when={props.note.isOwn && !editing()}>
          <Button
            variant="quiet"
            size="small"
            class="push-end"
            aria-label={`Edit the ${label().label.toLowerCase()} note`}
            onClick={() => setEditing(true)}
          >
            Edit
          </Button>
        </Show>
      </div>
      <Show when={props.line}>
        {(line) => (
          <Quote
            text={line().text}
            start={props.note.charStart}
            end={props.note.charEnd}
            onClick={() => props.onJump(line().id)}
          />
        )}
      </Show>
      <Show
        when={editing()}
        fallback={
          <>
            <Show when={props.note.syllables}>
              {(syllables) => (
                <p>
                  <SyllableMarks value={syllables()} tone={label().tone} />
                </p>
              )}
            </Show>
            <Show when={props.note.correction}>
              {(correction) => (
                <p>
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
          </>
        }
      >
        <NoteForm
          note={props.note}
          line={props.line}
          reload={props.reload}
          onSaved={saved}
          onCancel={() => setEditing(false)}
        />
      </Show>
    </ListItem>
  );
}

function NoteForm(props: {
  note: AnnotationView;
  line: LineView | undefined;
  reload: () => void;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const noted = () => (props.line ? notedText(props.line, noteRange(props.note)) : "");
  // Taken once, so a reload while the form is open keeps what was typed.
  const saved = untrack(() => props.note);
  const [type, setType] = createSignal<AnnotationType>(saved.type);
  const [text, setText] = createSignal(saved.note);
  const [wording, setWording] = createSignal(untrack(() => saved.correction ?? noted()));
  const [syllables, setSyllables] = createSignal(
    saved.syllables ? formatSyllables(parseSyllables(saved.syllables), "-") : "",
  );
  const saving = createTask();
  const removing = createTask();
  const busy = () => saving.busy() || removing.busy();
  const remove = () => {
    if (window.confirm("Delete this note? Its review card goes with it."))
      void removing.run(() => removeNote(props.note.id), props.onSaved);
  };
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
        <Select value={type()} onChange={(event) => setType(event.currentTarget.value as AnnotationType)}>
          <For each={ANNOTATION_TYPES}>
            {(option) => <option value={option}>{NOTE_TYPES[option].label}</option>}
          </For>
        </Select>
        <textarea
          data-slot="textarea"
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
        <ModelRecorder note={props.note} reload={props.reload} />
        <div class="row">
          <Button variant="primary" disabled={busy()} onClick={() => void save()}>
            Save
          </Button>
          <Button variant="quiet" onClick={() => props.onCancel()}>
            Cancel
          </Button>
          <Button variant="quiet-danger" class="push-end" disabled={busy()} onClick={remove}>
            Delete
          </Button>
        </div>
      </div>
      <ErrorText>{saving.error() ?? removing.error()}</ErrorText>
    </>
  );
}
