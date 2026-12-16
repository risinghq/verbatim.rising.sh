import { createMemo, For, Show } from "solid-js";
import type { Review, SuggestionView } from "@verbatim/contract";
import { cancelRun, confirmSuggestion, dismissSuggestion, startRun } from "../data/scoring";
import { createTask } from "../lib/data";
import { RUN_STATUS, isRunActive } from "../lib/labels";
import { Empty, ErrorText, MarkedLine } from "../ui";

type Analysis = NonNullable<Review["analysis"]>;

/** The tutor's view of WhisperX runs. The student never sees a suggestion until the tutor confirms it. */
export function SuggestionsPanel(props: {
  review: Review;
  analysis: Analysis;
  onJump: (lineId: string) => void;
  reload: () => void;
}) {
  const task = createTask();
  const run = () => props.analysis.run;
  const activeRun = () => {
    const latest = run();
    return latest && isRunActive(latest.status) ? latest : null;
  };
  const lineText = createMemo(() => new Map(props.review.lines.map((line) => [line.id, line.text])));

  return (
    <div class="stack">
      <div class="panel stack-sm">
        <Show
          when={run()}
          fallback={
            <p>WhisperX listens to the recording and flags words the student may have mispronounced.</p>
          }
        >
          {(latest) => (
            <>
              <p>
                {RUN_STATUS[latest().status]}
                {latest().status === "complete" &&
                  ` Read ${latest().wordsRead ?? 0} words and flagged ${latest().suggestionsCreated ?? 0}.`}
              </p>
              <Show when={latest().status === "failed"}>
                <ErrorText>{latest().error}</ErrorText>
              </Show>
            </>
          )}
        </Show>
        <Show when={props.analysis.confirmedCount > 0 || props.analysis.dismissedCount > 0}>
          <p class="muted">
            {props.analysis.confirmedCount} confirmed, {props.analysis.dismissedCount} dismissed.
          </p>
        </Show>
        <div class="row">
          <Show
            when={activeRun()}
            fallback={
              <button
                type="button"
                class="button primary"
                disabled={task.busy() || props.review.audio === null}
                onClick={() => void task.run(() => startRun(props.review.lesson.id), props.reload)}
              >
                {run() === null ? "Find likely slips" : "Run again"}
              </button>
            }
          >
            {(active) => (
              <button
                type="button"
                class="button"
                disabled={task.busy()}
                onClick={() => void task.run(() => cancelRun(active().id), props.reload)}
              >
                Cancel
              </button>
            )}
          </Show>
          <Show when={props.review.audio === null}>
            <span class="muted">This lesson has no recording.</span>
          </Show>
        </div>
        <ErrorText>{task.error()}</ErrorText>
      </div>
      <Show when={props.analysis.suggestions.length === 0 && run()?.status === "complete"}>
        <Empty title="Nothing left to review">
          <p class="muted">Every flagged word has been confirmed or dismissed.</p>
        </Empty>
      </Show>
      <Show when={props.analysis.suggestions.length > 0}>
        <ul class="list">
          <For each={props.analysis.suggestions} keyed={(suggestion) => suggestion.id}>
            {(suggestion) => (
              <SuggestionRow
                suggestion={suggestion()}
                text={lineText().get(suggestion().lineId) ?? ""}
                onJump={props.onJump}
                reload={props.reload}
              />
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}

function SuggestionRow(props: {
  suggestion: SuggestionView;
  text: string;
  onJump: (lineId: string) => void;
  reload: () => void;
}) {
  const task = createTask();

  return (
    <li class="note stack-sm">
      <button type="button" class="quote" onClick={() => props.onJump(props.suggestion.lineId)}>
        <MarkedLine text={props.text} start={props.suggestion.charStart} end={props.suggestion.charEnd} />
      </button>
      <p>
        {props.suggestion.note}
        <Show when={props.suggestion.confidence !== null}>
          <span class="muted">
            {" "}
            · heard with {Math.round((props.suggestion.confidence ?? 0) * 100)}% confidence
          </span>
        </Show>
      </p>
      <div class="row">
        <button
          type="button"
          class="button small"
          disabled={task.busy()}
          onClick={() => void task.run(() => confirmSuggestion(props.suggestion.id, {}), props.reload)}
        >
          Confirm
        </button>
        <button
          type="button"
          class="button quiet small"
          disabled={task.busy()}
          onClick={() => void task.run(() => dismissSuggestion(props.suggestion.id), props.reload)}
        >
          Dismiss
        </button>
      </div>
      <ErrorText>{task.error()}</ErrorText>
    </li>
  );
}
