import { createSignal, For, Show } from "solid-js";
import { MAX_READING_LENGTH, MAX_TOPIC_LENGTH, type AgendaItemView, type AgendaKind } from "../shared/agenda";
import type { Review } from "../shared/review";
import { AddFrom, bankChoices } from "../components/AddFrom";
import { questions } from "../data/interview";
import { addAgendaItem, editAgendaItem, removeAgendaItem } from "../data/lessons";
import { addBankQuestion } from "../data/rooms";
import { createRead, createTask } from "../lib/data";
import { count } from "../lib/format";
import { studentAuthor } from "../lib/labels";
import { Button } from "../ui/Button";
import { RadioChip } from "../ui/Chip";
import { Empty } from "../ui/Empty";
import { ErrorText } from "../ui/ErrorText";
import { List, ListAction, ListDetail, ListItem, ListSummary, ListTitle } from "../ui/List";
import { Panel } from "../ui/Panel";
import { WhenLoaded } from "../ui/Ready";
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
        <List>
          <For each={props.review.agenda} keyed={(item) => item.id}>
            {(item) => <AgendaRow item={item()} lesson={props.review.lesson} reload={props.reload} />}
          </For>
        </List>
      </Show>
      <Show when={!props.review.lesson.readOnly}>
        <AddToPlan review={props.review} reload={props.reload} />
      </Show>
    </div>
  );
}

/** Behind one button once there is a plan to read; an empty plan has nothing else to do. */
function AddToPlan(props: { review: Review; reload: () => void }) {
  const [asked, setAsked] = createSignal(false);
  return (
    <Show
      when={asked() || props.review.agenda.length === 0}
      fallback={
        <div>
          <Button onClick={() => setAsked(true)}>Add to the plan</Button>
        </div>
      }
    >
      <AgendaForm
        lessonId={props.review.lesson.id}
        reload={() => {
          // Adding the first item would otherwise close the form.
          setAsked(true);
          props.reload();
        }}
        onClose={asked() ? () => setAsked(false) : undefined}
      />
      <Show when={props.review.lesson.viewerRole === "tutor"}>
        <WhenLoaded>
          <AddFromBank lessonId={props.review.lesson.id} agenda={props.review.agenda} reload={props.reload} />
        </WhenLoaded>
      </Show>
    </Show>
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
  const author = () => studentAuthor(props.item.authorName, props.lesson);
  const takes = () => (props.item.takes.length > 0 ? count(props.item.takes.length, "take") : null);

  return (
    <ListItem>
      <Show
        when={!editing()}
        fallback={<AgendaEdit item={props.item} onClose={() => setEditing(false)} reload={props.reload} />}
      >
        <div class="row align-start">
          <div class="stack-sm grow">
            <Show
              when={isReading()}
              fallback={
                <>
                  <div>
                    <ListTitle>{props.item.text}</ListTitle>
                    <Show when={author()}>{(name) => <ListDetail>{name()}</ListDetail>}</Show>
                  </div>
                  <TopicPractice {...props} />
                </>
              }
            >
              <details>
                <ListSummary>
                  <ListTitle>{props.item.text}</ListTitle>
                  <ListDetail>{["Reading", takes(), author()].filter(Boolean).join(" · ")}</ListDetail>
                </ListSummary>
                <ReadingPractice {...props} />
              </details>
            </Show>
          </div>
          <Show when={props.item.isOwn}>
            <ListAction>
              <Button
                variant="quiet"
                size="small"
                aria-label={`Edit: ${props.item.text}`}
                onClick={() => setEditing(true)}
              >
                Edit
              </Button>
            </ListAction>
          </Show>
        </div>
      </Show>
    </ListItem>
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
        <Button variant="primary" size="small" disabled={busy()} onClick={save}>
          Save
        </Button>
        <Button variant="quiet" size="small" onClick={() => props.onClose()}>
          Cancel
        </Button>
        <Button variant="quiet-danger" size="small" class="push-end" disabled={busy()} onClick={remove}>
          Remove
        </Button>
      </div>
      <ErrorText>{saving.error() ?? removing.error()}</ErrorText>
    </>
  );
}

function AgendaForm(props: { lessonId: string; reload: () => void; onClose?: () => void }) {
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
    <Panel as="form" class="stack-sm" onSubmit={add}>
      <div class="row" role="radiogroup" aria-label="Add">
        <For each={KINDS}>
          {(option) => (
            <RadioChip checked={kind() === option} onClick={() => setKind(option)}>
              {option === "topic" ? "Topic" : "Reading"}
            </RadioChip>
          )}
        </For>
      </div>
      <AgendaFields kind={kind()} text={text()} body={body()} onText={setText} onBody={setBody} />
      <div class="row">
        <Button type="submit" variant="primary" size="small" disabled={adding.busy() || text().trim() === ""}>
          Add {kind()}
        </Button>
        <Show when={props.onClose}>
          {(close) => (
            <Button variant="quiet" size="small" onClick={() => close()()}>
              Done
            </Button>
          )}
        </Show>
      </div>
      <ErrorText>{adding.error()}</ErrorText>
    </Panel>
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
        data-slot="input"
        aria-label={isReading() ? "Reading title" : "Topic"}
        placeholder={isReading() ? "Title, such as “Countries of South America”" : "What to talk about"}
        maxlength={MAX_TOPIC_LENGTH}
        value={props.text}
        onInput={(event) => props.onText(event.currentTarget.value)}
      />
      <Show when={isReading()}>
        <textarea
          data-slot="textarea"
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
