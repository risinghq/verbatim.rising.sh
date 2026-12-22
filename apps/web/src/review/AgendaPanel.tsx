import { createMemo, createSignal, For, Show } from "solid-js";
import {
  MAX_PRACTICE_MS,
  MAX_READING_LENGTH,
  MAX_TOPIC_LENGTH,
  readingParts,
  type AgendaItemView,
  type AgendaKind,
  type PracticeTakeView,
  type Review,
} from "@verbatim/contract";
import { AddFrom, bankChoices } from "../components/AddFrom";
import { questions } from "../data/interview";
import { addAgendaItem, editAgendaItem, removeAgendaItem, removePractice } from "../data/lessons";
import { addBankQuestion } from "../data/rooms";
import { savePractice } from "../lib/api";
import { createRead, createTask } from "../lib/data";
import { Badge, Empty, ErrorText, WhenLoaded } from "../ui";
import { TakeRecorder, TakeRow } from "./Takes";

const KINDS = ["topic", "reading"] as const;

/** Topics and readings either side adds before, during or after the lesson. */
export function AgendaPanel(props: { review: Review; reload: () => void }) {
  return (
    <div class="stack">
      <Show
        when={props.review.agenda.length > 0}
        fallback={
          <Empty title="Nothing planned">
            <Show when={!props.review.lesson.readOnly}>
              <p class="muted">Add a topic to talk about, or a reading the student reads aloud.</p>
            </Show>
          </Empty>
        }
      >
        <ul class="list">
          <For each={props.review.agenda} keyed={(item) => item.id}>
            {(item) => <AgendaRow item={item()} lesson={props.review.lesson} reload={props.reload} />}
          </For>
        </ul>
      </Show>
      <Show when={!props.review.lesson.readOnly}>
        <Show when={props.review.lesson.viewerRole === "tutor"}>
          <WhenLoaded>
            <AddFromBank
              lessonId={props.review.lesson.id}
              agenda={props.review.agenda}
              reload={props.reload}
            />
          </WhenLoaded>
        </Show>
        <AgendaForm lessonId={props.review.lesson.id} reload={props.reload} />
      </Show>
    </div>
  );
}

/** The tutor's prepared questions, so a lesson can be planned from them. */
function AddFromBank(props: { lessonId: string; agenda: AgendaItemView[]; reload: () => void }) {
  const bank = createRead(() => questions());
  return (
    <AddFrom
      label="From your question bank"
      choices={bankChoices(bank(), props.agenda)}
      add={(id) => addBankQuestion(props.lessonId, id)}
      changed={props.reload}
    />
  );
}

type RowProps = { item: AgendaItemView; lesson: Review["lesson"]; reload: () => void };

function AgendaRow(props: RowProps) {
  const [editing, setEditing] = createSignal(false);
  const isReading = () => props.item.kind === "reading";

  return (
    <li class="note stack-sm">
      <div class="row wrap">
        <Show when={isReading()}>
          <Badge tone="purple">Reading</Badge>
        </Show>
        <span class="muted">{props.item.authorName ?? ""}</span>
        <Show when={props.item.isOwn && !editing()}>
          <button
            type="button"
            class="button quiet small note-actions"
            aria-label={`Edit: ${props.item.text}`}
            onClick={() => setEditing(true)}
          >
            Edit
          </button>
        </Show>
      </div>
      <Show
        when={!editing()}
        fallback={<AgendaEdit item={props.item} onClose={() => setEditing(false)} reload={props.reload} />}
      >
        <Show
          when={isReading()}
          fallback={
            <>
              <p>{props.item.text}</p>
              <TopicPractice {...props} />
            </>
          }
        >
          <details>
            <summary>
              <strong>{props.item.text}</strong>
              <Show when={props.item.takes.length > 0}>
                <span class="muted"> · {takeCount(props.item.takes.length)}</span>
              </Show>
            </summary>
            <ReadingPractice {...props} />
          </details>
        </Show>
      </Show>
    </li>
  );
}

function AgendaEdit(props: { item: AgendaItemView; onClose: () => void; reload: () => void }) {
  const [text, setText] = createSignal(() => props.item.text);
  const [body, setBody] = createSignal(() => props.item.body ?? "");
  const saving = createTask();
  const removing = createTask();
  const busy = () => saving.busy() || removing.busy();
  const done = () => {
    props.reload();
    props.onClose();
  };
  const remove = () => {
    if (window.confirm(`Remove this ${props.item.kind}?`))
      void removing.run(() => removeAgendaItem(props.item.id), done);
  };
  const save = () => {
    const patch =
      props.item.kind === "reading" ? { text: text().trim(), body: body().trim() } : { text: text().trim() };
    void saving.run(() => editAgendaItem(props.item.id, patch), done);
  };
  return (
    <>
      <AgendaFields kind={props.item.kind} text={text()} body={body()} onText={setText} onBody={setBody} />
      <div class="row">
        <button type="button" class="button primary small" disabled={busy()} onClick={save}>
          Save
        </button>
        <button type="button" class="button quiet small" onClick={() => props.onClose()}>
          Cancel
        </button>
        <button
          type="button"
          class="button quiet small danger form-delete"
          disabled={busy()}
          onClick={remove}
        >
          Remove
        </button>
      </div>
      <ErrorText>{saving.error() ?? removing.error()}</ErrorText>
    </>
  );
}

/** Practice is the student's, so the tutor hears the takes and records none. */
const canPractise = ({ viewerRole, readOnly }: Review["lesson"]) => viewerRole === "student" && !readOnly;

const takeCount = (count: number) => (count === 1 ? "1 take" : `${count} takes`);

/**
 * Each part of the reading with its own recorder, since each take is scored
 * against one part. Takes on text the item no longer holds stay listed apart.
 */
function ReadingPractice(props: RowProps) {
  const parts = createMemo(() => readingParts(props.item.body ?? ""));
  const earlier = createMemo(() => {
    const current = parts();
    return props.item.takes.filter(
      (take) => take.expectedText !== null && !current.includes(take.expectedText),
    );
  });
  return (
    <div class="stack-sm takes">
      <For each={parts()} keyed={false}>
        {(part, index) => (
          <section class="stack-sm">
            <p class="reading-part">{part()}</p>
            <Show when={canPractise(props.lesson)}>
              <TakeRecorder
                label={parts().length === 1 ? "Record yourself reading it" : "Record this part"}
                maxMs={MAX_PRACTICE_MS}
                save={(blob, durationMs) => savePractice(props.item.id, blob, durationMs, index)}
                onSaved={props.reload}
              />
            </Show>
            <PracticeTakes
              takes={props.item.takes.filter((take) => take.expectedText === part())}
              viewerId={props.lesson.viewerId}
              reload={props.reload}
            />
          </section>
        )}
      </For>
      <Show when={earlier().length > 0}>
        <section class="stack-sm">
          <h3 class="muted">Takes on an earlier version</h3>
          <PracticeTakes takes={earlier()} viewerId={props.lesson.viewerId} reload={props.reload} />
        </section>
      </Show>
    </div>
  );
}

/** A topic take is free speech, so it is kept for listening and never scored. */
function TopicPractice(props: RowProps) {
  return (
    <div class="stack-sm takes">
      <Show when={canPractise(props.lesson)}>
        <TakeRecorder
          label="Record yourself talking about it"
          maxMs={MAX_PRACTICE_MS}
          save={(blob, durationMs) => savePractice(props.item.id, blob, durationMs)}
          onSaved={props.reload}
        />
      </Show>
      <PracticeTakes takes={props.item.takes} viewerId={props.lesson.viewerId} reload={props.reload} />
    </div>
  );
}

type TakesProps = { takes: PracticeTakeView[]; viewerId: string; reload: () => void };

/** The newest take, with the ones before it folded away. */
function PracticeTakes(props: TakesProps) {
  const before = () => props.takes.slice(0, -1).toReversed();
  return (
    <>
      <TakeList {...props} takes={props.takes.slice(-1)} />
      <Show when={before().length > 0}>
        <details>
          <summary class="muted">{takeCount(before().length)} before it</summary>
          <TakeList {...props} takes={before()} />
        </details>
      </Show>
    </>
  );
}

function TakeList(props: TakesProps) {
  return (
    <Show when={props.takes.length > 0}>
      <ul class="list">
        <For each={props.takes} keyed={(take) => take.id}>
          {(take) => (
            <TakeRow
              take={take()}
              canDelete={take().recordedBy === props.viewerId}
              remove={() => removePractice(take().id)}
              onRemoved={props.reload}
            />
          )}
        </For>
      </ul>
    </Show>
  );
}

function AgendaForm(props: { lessonId: string; reload: () => void }) {
  const [kind, setKind] = createSignal<AgendaKind>("topic");
  const [text, setText] = createSignal("");
  const [body, setBody] = createSignal("");
  const adding = createTask();

  const add = (event: SubmitEvent) => {
    event.preventDefault();
    const chosen = kind();
    const item =
      chosen === "reading"
        ? { kind: chosen, text: text().trim(), body: body().trim() }
        : { kind: chosen, text: text().trim() };
    void adding.run(
      () => addAgendaItem(props.lessonId, item),
      () => {
        props.reload();
        setText("");
        setBody("");
      },
    );
  };

  return (
    <form class="panel stack-sm" onSubmit={add}>
      <div class="row" role="radiogroup" aria-label="Add">
        <For each={KINDS}>
          {(option) => (
            <button
              type="button"
              role="radio"
              class="chip"
              aria-checked={kind() === option ? "true" : "false"}
              onClick={() => setKind(option)}
            >
              {option === "topic" ? "Topic" : "Reading"}
            </button>
          )}
        </For>
      </div>
      <AgendaFields kind={kind()} text={text()} body={body()} onText={setText} onBody={setBody} />
      <div class="row">
        <button type="submit" class="button primary small" disabled={adding.busy() || text().trim() === ""}>
          Add {kind()}
        </button>
      </div>
      <ErrorText>{adding.error()}</ErrorText>
    </form>
  );
}

function AgendaFields(props: {
  kind: AgendaKind;
  text: string;
  body: string;
  onText: (text: string) => void;
  onBody: (body: string) => void;
}) {
  const isReading = () => props.kind === "reading";
  return (
    <>
      <input
        class="input"
        aria-label={isReading() ? "Reading title" : "Topic"}
        placeholder={isReading() ? "Title, such as “Countries of South America”" : "What to talk about"}
        maxlength={MAX_TOPIC_LENGTH}
        value={props.text}
        onInput={(event) => props.onText(event.currentTarget.value)}
      />
      <Show when={isReading()}>
        <textarea
          class="input"
          rows={6}
          aria-label="Passage"
          placeholder="Paste the text the student reads aloud"
          maxlength={MAX_READING_LENGTH}
          value={props.body}
          onInput={(event) => props.onBody(event.currentTarget.value)}
        />
      </Show>
    </>
  );
}
