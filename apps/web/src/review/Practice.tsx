import { createMemo, createSignal, For, Show } from "solid-js";
import { MAX_PRACTICE_MS, type Topic } from "@verbatim/contract";
import { questions } from "../data/interview";
import { createRead } from "../lib/data";
import { formatDuration } from "../lib/format";
import { DIFFICULTY, TOPIC } from "../lib/labels";
import { createRecorder } from "../lib/recorder";
import { ErrorText, PageHeader, Ready } from "../ui";
import { STARTER_QUESTIONS, type PracticeQuestion } from "./starters";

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
      <select
        class="input topic-filter"
        aria-label="Filter by topic"
        value={topic()}
        onChange={(event) => setTopic(event.currentTarget.value as Topic | "all")}
      >
        <option value="all">All topics</option>
        <For each={topics()}>{(option) => <option value={option}>{TOPIC[option].label}</option>}</For>
      </select>
      <ul class="list">
        <For each={shown()} keyed={(question) => question.id}>
          {(question) => (
            <QuestionRow
              question={question()}
              open={openId() === question().id}
              onToggle={() => setOpenId((id) => (id === question().id ? null : question().id))}
            />
          )}
        </For>
      </ul>
    </>
  );
}

function QuestionRow(props: { question: PracticeQuestion; open: boolean; onToggle: () => void }) {
  return (
    <li class="list-row align-start">
      <div class="list-main practice-question">
        <p class="practice-prompt">{props.question.prompt}</p>
        <p class="muted">
          {TOPIC[props.question.topic].label} · {DIFFICULTY[props.question.difficulty].label}
        </p>
        <Show when={props.open}>
          <AnswerRecorder />
        </Show>
      </div>
      <button
        type="button"
        class="button small"
        aria-expanded={props.open ? "true" : "false"}
        aria-label={`${props.open ? "Close" : "Practise"}: ${props.question.prompt}`}
        onClick={() => props.onToggle()}
      >
        {props.open ? "Close" : "Practise"}
      </button>
    </li>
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
        <button type="button" class="button" data-recording={recorder.recording()} onClick={recorder.toggle}>
          {recorder.recording()
            ? `Stop · ${formatDuration(recorder.elapsedMs())}`
            : recorder.take()
              ? "Record again"
              : "Record your answer"}
        </button>
        <Show when={!recorder.recording() && recorder.take()}>
          {(take) => <audio src={take().url} controls aria-label="Your answer" />}
        </Show>
      </div>
      <ErrorText>{recorder.error()}</ErrorText>
    </Show>
  );
}
