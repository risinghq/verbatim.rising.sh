import { createMemo, createSignal, For, Show } from "solid-js";
import type { Topic } from "../shared/interview";
import { MAX_PRACTICE_MS } from "../shared/takes";
import { questions } from "../data/interview";
import { createRead } from "../lib/data";
import { formatDuration } from "../lib/format";
import { DIFFICULTY, TOPIC } from "../lib/labels";
import { createRecorder } from "../lib/recorder";
import { Button } from "../ui/Button";
import { Clip } from "../ui/Clip";
import { ErrorText } from "../ui/ErrorText";
import { List, ListAction, ListDetail, ListMain, ListRow, ListTitle } from "../ui/List";
import { PageHeader } from "../ui/PageHeader";
import { Ready } from "../ui/Ready";
import { Select } from "../ui/Select";
import { STARTER_QUESTIONS, type PracticeQuestion } from "./starters";
import styles from "./Practice.module.css";

/** The student's page of interview questions to answer aloud. The tutor's own come first. */
export function Practice() {
  const bank = createRead(() => questions());
  return (
    <>
      <PageHeader title="Questions" />
      <p class="muted">
        Answer aloud, then listen back. Your recording stays in this browser and is not saved.
      </p>
      <Ready>
        <QuestionList questions={[...(bank() ?? []), ...STARTER_QUESTIONS]} />
      </Ready>
    </>
  );
}

function QuestionList(props: { questions: PracticeQuestion[] }) {
  const [topic, setTopic] = createSignal<Topic | "all">("all");
  const [openId, setOpenId] = createSignal<string | null>(null);
  const topics = createMemo(() => [...new Set(props.questions.map((question) => question.topic))]);
  const shown = () => props.questions.filter((question) => topic() === "all" || question.topic === topic());

  return (
    <>
      <Select
        class={styles.filter}
        aria-label="Filter by topic"
        value={topic()}
        onChange={(event) => setTopic(event.currentTarget.value as Topic | "all")}
      >
        <option value="all">All topics</option>
        <For each={topics()}>{(option) => <option value={option}>{TOPIC[option].label}</option>}</For>
      </Select>
      <List>
        <For each={shown()} keyed={(question) => question.id}>
          {(question) => (
            <QuestionRow
              question={question()}
              open={openId() === question().id}
              onToggle={() => setOpenId((id) => (id === question().id ? null : question().id))}
            />
          )}
        </For>
      </List>
    </>
  );
}

function QuestionRow(props: { question: PracticeQuestion; open: boolean; onToggle: () => void }) {
  return (
    <ListRow align="start">
      <ListMain>
        <ListTitle>{props.question.prompt}</ListTitle>
        <ListDetail>
          {TOPIC[props.question.topic].label} · {DIFFICULTY[props.question.difficulty].label}
        </ListDetail>
        <Show when={props.open}>
          <div class={styles.answer}>
            <AnswerRecorder />
          </div>
        </Show>
      </ListMain>
      <ListAction>
        <Button
          variant="quiet"
          size="small"
          aria-expanded={props.open ? "true" : "false"}
          aria-label={`${props.open ? "Close" : "Practise"}: ${props.question.prompt}`}
          onClick={() => props.onToggle()}
        >
          {props.open ? "Close" : "Practise"}
        </Button>
      </ListAction>
    </ListRow>
  );
}

function AnswerRecorder() {
  const recorder = createRecorder(() => MAX_PRACTICE_MS);
  return (
    <Show
      when={recorder.supported}
      fallback={<p class="muted">This browser cannot record from the microphone.</p>}
    >
      <div class="row wrap">
        <Button variant={recorder.recording() ? "recording" : undefined} onClick={recorder.toggle}>
          {recorder.recording()
            ? `Stop · ${formatDuration(recorder.elapsedMs())}`
            : recorder.take()
              ? "Record again"
              : "Record your answer"}
        </Button>
        <Show when={!recorder.recording() && recorder.take()}>
          {(take) => <Clip src={take().url} durationMs={take().durationMs} name="answer" />}
        </Show>
      </div>
      <ErrorText>{recorder.error()}</ErrorText>
    </Show>
  );
}
