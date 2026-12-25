import { createMemo, createSignal, createStore, For, onSettled, refresh, Show, snapshot } from "solid-js";
import { DIFFICULTIES, TOPICS, type Difficulty, type Question, type Topic } from "../shared/interview";
import { addQuestion, editQuestion, questions as loadQuestions, removeQuestion } from "../data/interview";
import { useAccount } from "../lib/account";
import { createRead, createTask } from "../lib/data";
import { count } from "../lib/format";
import { DIFFICULTY, TOPIC } from "../lib/labels";
import { Practice } from "../study/Practice";
import { Button } from "../ui/Button";
import { Empty } from "../ui/Empty";
import { ErrorText } from "../ui/ErrorText";
import { Field } from "../ui/Field";
import { List, ListAction, ListDetail, ListMain, ListRow, ListTitle } from "../ui/List";
import { PageHeader } from "../ui/PageHeader";
import { Panel } from "../ui/Panel";
import { Ready } from "../ui/Ready";
import { Select } from "../ui/Select";

const NEW = "new";

/** Up to this many questions fit on a screen, so nobody needs to filter them. */
const FILTER_ABOVE = 5;

const matches = (question: Question, needle: string) =>
  question.prompt.toLowerCase().includes(needle) ||
  question.tags.some((tag) => tag.includes(needle)) ||
  TOPIC[question.topic].label.toLowerCase().includes(needle);

/** The tutor writes the questions here, and the student practises them. */
export default function QuestionsPage() {
  const { me } = useAccount();
  return (
    <Show when={me().role === "tutor"} fallback={<Practice />}>
      <QuestionBank />
    </Show>
  );
}

function QuestionBank() {
  const questions = createRead(loadQuestions);
  const [filter, setFilter] = createSignal("");
  const [editing, setEditing] = createSignal<string | null>(null);
  const shown = () => {
    const needle = filter().trim().toLowerCase();
    return needle ? questions().filter((question) => matches(question, needle)) : questions();
  };
  const saved = () => {
    setEditing(null);
    refresh(questions);
  };

  return (
    <>
      <PageHeader title="Questions">
        <Show when={editing() !== NEW}>
          <Button variant="primary" onClick={() => setEditing(NEW)}>
            New question
          </Button>
        </Show>
      </PageHeader>
      <Show when={editing() === NEW}>
        <QuestionForm onSaved={saved} onCancel={() => setEditing(null)} />
      </Show>
      <Ready>
        <Show
          when={questions().length > 0}
          fallback={
            <Empty title="No questions yet">
              <p class="muted">Write one, then ask it on the lesson's board or tag an answer with it.</p>
            </Empty>
          }
        >
          <Show when={questions().length > FILTER_ABOVE}>
            <input
              data-slot="input"
              type="search"
              value={filter()}
              onInput={(event) => setFilter(event.currentTarget.value)}
              placeholder="Filter by text, tag or topic"
              aria-label="Filter questions"
            />
          </Show>
          <Show when={shown().length === 0}>
            <p class="muted">No question matches “{filter()}”.</p>
          </Show>
          <List>
            <For each={shown()} keyed={(question) => question.id}>
              {(question) => (
                <Show
                  when={editing() === question().id}
                  fallback={<QuestionRow question={question()} onEdit={() => setEditing(question().id)} />}
                >
                  <li>
                    <QuestionForm question={question()} onSaved={saved} onCancel={() => setEditing(null)} />
                  </li>
                </Show>
              )}
            </For>
          </List>
        </Show>
      </Ready>
    </>
  );
}

function QuestionRow(props: { question: Question; onEdit: () => void }) {
  const details = () => {
    const { topic, difficulty, tags, usageCount } = props.question;
    const used = usageCount > 0 && count(usageCount, "tagged answer");
    return [TOPIC[topic].label, DIFFICULTY[difficulty].label, ...tags, used].filter(Boolean).join(" · ");
  };
  return (
    <ListRow align="start">
      <ListMain>
        <ListTitle>{props.question.prompt}</ListTitle>
        <ListDetail>{details()}</ListDetail>
      </ListMain>
      <Show when={props.question.mine}>
        <ListAction>
          <Button
            variant="quiet"
            size="small"
            aria-label={`Edit: ${props.question.prompt}`}
            onClick={() => props.onEdit()}
          >
            Edit
          </Button>
        </ListAction>
      </Show>
    </ListRow>
  );
}

type Draft = { topic: Topic; difficulty: Difficulty; prompt: string; tags: string };

const draftOf = (question?: Question): Draft => ({
  topic: question?.topic ?? "algorithms",
  difficulty: question?.difficulty ?? "medium",
  prompt: question?.prompt ?? "",
  tags: question?.tags.join(", ") ?? "",
});

const sameDraft = (a: Draft, b: Draft) =>
  a.topic === b.topic && a.difficulty === b.difficulty && a.prompt === b.prompt && a.tags === b.tags;

const splitTags = (tags: string) =>
  tags
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);

function QuestionForm(props: { question?: Question; onSaved: () => void; onCancel: () => void }) {
  // The list reloads while a question is being edited. Only a changed question resets the draft.
  const saved = createMemo(() => draftOf(props.question), { equals: sameDraft });
  const [draft, setDraft] = createStore<Draft>((d) => {
    Object.assign(d, saved());
  }, draftOf());
  const saving = createTask();
  const removing = createTask();
  const busy = () => saving.busy() || removing.busy();
  const remove = (id: string) => {
    if (window.confirm("Delete this question?"))
      void removing.run(
        () => removeQuestion(id),
        () => props.onSaved(),
      );
  };
  let prompt!: HTMLTextAreaElement;
  onSettled(() => prompt.focus());

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const { tags, ...rest } = snapshot(draft);
    const input = { ...rest, prompt: rest.prompt.trim(), tags: splitTags(tags) };
    const editedId = props.question?.id;
    void saving.run(
      async () => {
        await (editedId ? editQuestion(editedId, input) : addQuestion(input));
      },
      () => props.onSaved(),
    );
  };

  return (
    <Panel as="form" class="stack-sm" onSubmit={submit}>
      <Field label="Question">
        <textarea
          data-slot="textarea"
          ref={prompt}
          rows={3}
          value={draft.prompt}
          onInput={(event) => {
            const { value } = event.currentTarget;
            setDraft((d) => {
              d.prompt = value;
            });
          }}
          required
        />
      </Field>
      <div class="row wrap">
        <Field label="Topic">
          <Select
            value={draft.topic}
            onChange={(event) => {
              const value = event.currentTarget.value as Topic;
              setDraft((d) => {
                d.topic = value;
              });
            }}
          >
            <For each={TOPICS}>{(topic) => <option value={topic}>{TOPIC[topic].label}</option>}</For>
          </Select>
        </Field>
        <Field label="Difficulty">
          <Select
            value={draft.difficulty}
            onChange={(event) => {
              const value = event.currentTarget.value as Difficulty;
              setDraft((d) => {
                d.difficulty = value;
              });
            }}
          >
            <For each={DIFFICULTIES}>
              {(difficulty) => <option value={difficulty}>{DIFFICULTY[difficulty].label}</option>}
            </For>
          </Select>
        </Field>
        <Field grow label="Tags, separated by commas">
          <input
            data-slot="input"
            value={draft.tags}
            onInput={(event) => {
              const { value } = event.currentTarget;
              setDraft((d) => {
                d.tags = value;
              });
            }}
            placeholder="graphs, caching"
          />
        </Field>
      </div>
      <ErrorText>{saving.error() ?? removing.error()}</ErrorText>
      <div class="row">
        <Button type="submit" variant="primary" disabled={busy() || !draft.prompt.trim()}>
          {props.question ? "Save" : "Add question"}
        </Button>
        <Button variant="quiet" onClick={() => props.onCancel()}>
          Cancel
        </Button>
        <Show when={props.question}>
          {(question) => (
            <Button
              variant="quiet-danger"
              class="push-end"
              disabled={busy()}
              onClick={() => remove(question().id)}
            >
              Delete
            </Button>
          )}
        </Show>
      </div>
    </Panel>
  );
}
