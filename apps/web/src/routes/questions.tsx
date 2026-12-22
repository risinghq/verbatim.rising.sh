import { createMemo, createSignal, createStore, For, onSettled, refresh, Show, snapshot } from "solid-js";
import { DIFFICULTIES, TOPICS, type Difficulty, type Question, type Topic } from "@verbatim/contract";
import { addQuestion, editQuestion, questions as loadQuestions, removeQuestion } from "../data/interview";
import { useAccount } from "../lib/account";
import { createRead, createTask } from "../lib/data";
import { count } from "../lib/format";
import { DIFFICULTY, TOPIC } from "../lib/labels";
import { Badge, Empty, ErrorText, PageHeader, Ready } from "../ui";

const NEW = "new";

const matches = (question: Question, needle: string) =>
  question.prompt.toLowerCase().includes(needle) ||
  question.tags.some((tag) => tag.includes(needle)) ||
  TOPIC[question.topic].label.toLowerCase().includes(needle);

export default function QuestionsPage() {
  const { me } = useAccount();
  const questions = createRead(loadQuestions);
  const [filter, setFilter] = createSignal("");
  const [editing, setEditing] = createSignal<string | null>(null);
  const isTutor = () => me().role === "tutor";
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
        <Show when={isTutor() && editing() !== NEW}>
          <button type="button" class="button primary" onClick={() => setEditing(NEW)}>
            New question
          </button>
        </Show>
      </PageHeader>
      <p class="muted">
        {isTutor()
          ? "The interview questions you ask. Tag a stretch of a lesson with one to grade the answer."
          : "The interview questions your tutor asks in lessons."}
      </p>
      <Show when={editing() === NEW}>
        <QuestionForm onSaved={saved} onCancel={() => setEditing(null)} />
      </Show>
      <Ready>
        <Show
          when={questions().length > 0}
          fallback={
            <Empty title="No questions yet">
              <Show when={isTutor()}>
                <p class="muted">Write the first question you plan to ask.</p>
              </Show>
            </Empty>
          }
        >
          <input
            class="input"
            type="search"
            value={filter()}
            onInput={(event) => setFilter(event.currentTarget.value)}
            placeholder="Filter by text, tag or topic"
            aria-label="Filter questions"
          />
          <Show when={shown().length === 0}>
            <p class="muted">No question matches “{filter()}”.</p>
          </Show>
          <ul class="list">
            <For each={shown()} keyed={(question) => question.id}>
              {(question) => (
                <Show
                  when={editing() === question().id}
                  fallback={
                    <QuestionRow
                      question={question()}
                      canEdit={isTutor()}
                      onEdit={() => setEditing(question().id)}
                      onRemoved={() => refresh(questions)}
                    />
                  }
                >
                  <li>
                    <QuestionForm question={question()} onSaved={saved} onCancel={() => setEditing(null)} />
                  </li>
                </Show>
              )}
            </For>
          </ul>
        </Show>
      </Ready>
    </>
  );
}

function QuestionRow(props: {
  question: Question;
  canEdit: boolean;
  onEdit: () => void;
  onRemoved: () => void;
}) {
  const removing = createTask();
  const remove = () => {
    if (confirm("Delete this question?")) {
      void removing.run(() => removeQuestion(props.question.id), props.onRemoved);
    }
  };

  return (
    <li class="list-row align-start question-row">
      <span class="list-main">
        <span>{props.question.prompt}</span>
        <span class="row wrap">
          <Badge tone={TOPIC[props.question.topic].tone}>{TOPIC[props.question.topic].label}</Badge>
          <Badge tone={DIFFICULTY[props.question.difficulty].tone}>
            {DIFFICULTY[props.question.difficulty].label}
          </Badge>
          <For each={props.question.tags}>{(tag) => <span class="tag">{tag}</span>}</For>
          <span class="muted">
            {props.question.usageCount === 0
              ? "not asked yet"
              : count(props.question.usageCount, "tagged answer")}
          </span>
        </span>
        <ErrorText>{removing.error()}</ErrorText>
      </span>
      <Show when={props.canEdit}>
        <span class="row">
          <button type="button" class="button quiet" onClick={() => props.onEdit()}>
            Edit
          </button>
          <button type="button" class="button quiet danger" disabled={removing.busy()} onClick={remove}>
            Delete
          </button>
        </span>
      </Show>
    </li>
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
    <form class="panel stack-sm" onSubmit={submit}>
      <label class="field">
        <span>Question</span>
        <textarea
          ref={prompt}
          class="input"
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
      </label>
      <div class="row wrap">
        <label class="field">
          <span>Topic</span>
          <select
            class="input"
            value={draft.topic}
            onChange={(event) => {
              const value = event.currentTarget.value as Topic;
              setDraft((d) => {
                d.topic = value;
              });
            }}
          >
            <For each={TOPICS}>{(topic) => <option value={topic}>{TOPIC[topic].label}</option>}</For>
          </select>
        </label>
        <label class="field">
          <span>Difficulty</span>
          <select
            class="input"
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
          </select>
        </label>
        <label class="field grow">
          <span>Tags, separated by commas</span>
          <input
            class="input"
            value={draft.tags}
            onInput={(event) => {
              const { value } = event.currentTarget;
              setDraft((d) => {
                d.tags = value;
              });
            }}
            placeholder="graphs, caching"
          />
        </label>
      </div>
      <ErrorText>{saving.error()}</ErrorText>
      <div class="row">
        <button type="submit" class="button primary" disabled={saving.busy() || !draft.prompt.trim()}>
          {props.question ? "Save" : "Add question"}
        </button>
        <button type="button" class="button quiet" onClick={() => props.onCancel()}>
          Cancel
        </button>
      </div>
    </form>
  );
}
