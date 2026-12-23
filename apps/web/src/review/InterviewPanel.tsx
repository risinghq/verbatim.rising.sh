import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { Question, Review, SegmentView } from "@verbatim/contract";
import { addSegment, editSegment, questions as loadQuestions, removeSegment } from "../data/interview";
import { createRead, createTask } from "../lib/data";
import { TOPIC } from "../lib/labels";
import { Badge, ErrorText, Ready } from "../ui";
import { RubricEditor, RubricView } from "./Rubric";

/** A stretch of lines the tutor selected, waiting for a question. */
export type Span = { startLineId: string; endLineId: string };

type PanelProps = {
  review: Review;
  isTutor: boolean;
  span: Span | null;
  onSpanDone: () => void;
  onJump: (lineId: string) => void;
  reload: () => void;
};

export function InterviewPanel(props: PanelProps) {
  return (
    <Show when={props.isTutor} fallback={<Answers {...props} questions={[]} />}>
      <TutorAnswers {...props} />
    </Show>
  );
}

function TutorAnswers(props: PanelProps) {
  const questions = createRead(loadQuestions);
  return (
    <Ready>
      <Answers {...props} questions={questions()} />
    </Ready>
  );
}

function Answers(props: PanelProps & { questions: Question[] }) {
  const segments = createMemo(() => props.review.segments.toSorted((a, b) => a.startOrder - b.startOrder));

  return (
    <div class="stack">
      <Show when={props.isTutor && props.span}>
        {(span) => (
          <TagSpan
            review={props.review}
            span={span()}
            questions={props.questions}
            onDone={props.onSpanDone}
            reload={props.reload}
          />
        )}
      </Show>
      <For each={segments()} keyed={(segment) => segment.id}>
        {(segment) => (
          <SegmentCard
            segment={segment()}
            isTutor={props.isTutor}
            questions={props.questions}
            onJump={props.onJump}
            reload={props.reload}
          />
        )}
      </For>
    </div>
  );
}

/** Shows `value`; a pick is only reported, so the shown question changes once `value` does. */
function QuestionSelect(props: { questions: Question[]; value: string; onPick: (id: string) => void }) {
  return (
    <select
      class="input"
      value={props.value}
      onChange={(event) => {
        const picked = event.currentTarget.value;
        event.currentTarget.value = props.value;
        props.onPick(picked);
      }}
    >
      <option value="" disabled>
        Pick a question
      </option>
      <For each={props.questions}>{(question) => <option value={question.id}>{question.prompt}</option>}</For>
    </select>
  );
}

function TagSpan(props: {
  review: Review;
  span: Span;
  questions: Question[];
  onDone: () => void;
  reload: () => void;
}) {
  const [questionId, setQuestionId] = createSignal("");
  const saving = createTask();
  const lineNumber = (id: string) => (props.review.lines.find((line) => line.id === id)?.order ?? 0) + 1;

  // In a long pane this form can open out of sight.
  const [form, setForm] = createSignal<HTMLDivElement>();
  createEffect(
    () => ({ span: props.span, element: form() }),
    ({ element }) => void element?.scrollIntoView({ block: "nearest" }),
  );
  const save = () =>
    saving.run(
      () => addSegment(props.review.lesson.id, { questionId: questionId(), ...props.span }),
      () => {
        props.reload();
        props.onDone();
      },
    );

  return (
    <div class="panel stack-sm tag-form" ref={setForm}>
      <p>
        Tag lines {lineNumber(props.span.startLineId)} to {lineNumber(props.span.endLineId)} as an answer
      </p>
      <Show
        when={props.questions.length > 0}
        fallback={
          <p class="muted">
            No questions yet. <a href="/questions">Add one</a> first.
          </p>
        }
      >
        <QuestionSelect questions={props.questions} value={questionId()} onPick={setQuestionId} />
      </Show>
      <ErrorText>{saving.error()}</ErrorText>
      <div class="row">
        <button
          type="button"
          class="button primary"
          disabled={!questionId() || saving.busy()}
          onClick={() => void save()}
        >
          Tag answer
        </button>
        <button type="button" class="button quiet" onClick={() => props.onDone()}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function SegmentCard(props: {
  segment: SegmentView;
  isTutor: boolean;
  questions: Question[];
  onJump: (lineId: string) => void;
  reload: () => void;
}) {
  const task = createTask();
  const pick = (questionId: string) =>
    void task.run(() => editSegment(props.segment.id, { questionId }), props.reload);
  const remove = () => {
    if (window.confirm("Remove this tagged answer and its rubric?"))
      void task.run(() => removeSegment(props.segment.id), props.reload);
  };

  return (
    <article class="panel stack-sm">
      <div class="row wrap">
        <Show when={props.segment.question}>
          {(question) => <Badge tone={TOPIC[question().topic].tone}>{TOPIC[question().topic].label}</Badge>}
        </Show>
        <button
          type="button"
          class="button quiet small"
          onClick={() => props.onJump(props.segment.startLineId)}
        >
          Lines {props.segment.startOrder + 1}–{props.segment.endOrder + 1}
        </button>
      </div>
      <Show
        when={props.isTutor}
        fallback={
          <>
            <p class="segment-question">
              {props.segment.question?.prompt ?? "A question that was since removed"}
            </p>
            <RubricView segment={props.segment} />
          </>
        }
      >
        <QuestionSelect questions={props.questions} value={props.segment.questionId} onPick={pick} />
        <RubricEditor segment={props.segment} reload={props.reload} />
        <div class="row">
          <button type="button" class="button quiet small danger" disabled={task.busy()} onClick={remove}>
            Remove answer
          </button>
        </div>
      </Show>
      <ErrorText>{task.error()}</ErrorText>
    </article>
  );
}
