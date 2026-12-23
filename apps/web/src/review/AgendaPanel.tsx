import { createSignal, For, Show } from "solid-js";
import {
  MAX_READING_LENGTH,
  MAX_TOPIC_LENGTH,
  type AgendaItemView,
  type AgendaKind,
  type Review,
} from "@verbatim/contract";
import { AddFrom, bankChoices } from "../components/AddFrom";
import { questions } from "../data/interview";
import { addAgendaItem, editAgendaItem, removeAgendaItem } from "../data/lessons";
import { addBankQuestion } from "../data/rooms";
import { createRead, createTask } from "../lib/data";
import { count } from "../lib/format";
import { Badge, Empty, ErrorText, WhenLoaded } from "../ui";
import { ReadingPractice, TopicPractice } from "./AgendaTakes";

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
                <span class="muted"> · {count(props.item.takes.length, "take")}</span>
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
