import { createMemo, For, Show } from "solid-js";
import type { SuggestionView } from "../shared/analysis";
import type { Review } from "../shared/review";
import { cancelRun, confirmSuggestion, dismissSuggestion, startRun } from "../data/scoring";
import { createTask } from "../lib/data";
import { count } from "../lib/format";
import { RUN_STATUS, isRunActive } from "../lib/labels";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import { List, ListItem } from "../ui/List";
import { Notice } from "../ui/Notice";
import { Quote } from "./Quote";

type Analysis = NonNullable<Review["analysis"]>;
type Run = Analysis["run"];

/**
 * What WhisperX flagged, above the tutor's own notes while there is something to
 * decide. The student never sees a suggestion until the tutor confirms it.
 */
export function SuggestedNotes(props: {
  review: Review;
  analysis: Analysis;
  onJump: (lineId: string) => void;
  reload: () => void;
}) {
  const cancelling = createTask();
  const activeRun = () => {
    const { run } = props.analysis;
    return run && isRunActive(run.status) ? run : null;
  };
  const lineText = createMemo(() => new Map(props.review.lines.map((line) => [line.id, line.text])));

  return (
    <>
      <Show when={activeRun()}>
        {(active) => (
          <Notice class="stack-sm">
            <div class="row">
              <span class="grow">{RUN_STATUS[active().status]}</span>
              <Button
                variant="quiet"
                size="small"
                disabled={cancelling.busy()}
                onClick={() => void cancelling.run(() => cancelRun(active().id), props.reload)}
              >
                Cancel
              </Button>
            </div>
            <ErrorText>{cancelling.error()}</ErrorText>
          </Notice>
        )}
      </Show>
      <Show when={props.analysis.suggestions.length > 0}>
        <section class="stack-sm" aria-labelledby="suggested-notes">
          <h2 id="suggested-notes" class="muted">
            Suggested notes
          </h2>
          <List>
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
          </List>
        </section>
      </Show>
    </>
  );
}

/** Starts a run over the recording, and says how the last one ended. */
export function FindSlips(props: { lessonId: string; run: Run; reload: () => void }) {
  const starting = createTask();
  const outcome = () => {
    if (props.run?.status !== "complete") return null;
    return `Listened to ${count(props.run.wordsRead ?? 0, "word")} and flagged ${props.run.suggestionsCreated ?? 0}.`;
  };
  return (
    <Show when={!props.run || !isRunActive(props.run.status)}>
      <div class="stack-sm">
        <div class="row wrap">
          <Button
            variant="quiet"
            size="small"
            title="WhisperX listens to the recording and flags words that may be mispronounced"
            disabled={starting.busy()}
            onClick={() => void starting.run(() => startRun(props.lessonId), props.reload)}
          >
            {props.run ? "Find likely slips again" : "Find likely slips"}
          </Button>
          <Show when={outcome()}>{(text) => <span class="muted">{text()}</span>}</Show>
        </div>
        <ErrorText>{starting.error() ?? (props.run?.status === "failed" ? props.run.error : null)}</ErrorText>
      </div>
    </Show>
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
    <ListItem>
      <Quote
        text={props.text}
        start={props.suggestion.charStart}
        end={props.suggestion.charEnd}
        onClick={() => props.onJump(props.suggestion.lineId)}
      />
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
        <Button
          size="small"
          disabled={task.busy()}
          onClick={() => void task.run(() => confirmSuggestion(props.suggestion.id, {}), props.reload)}
        >
          Confirm
        </Button>
        <Button
          variant="quiet"
          size="small"
          disabled={task.busy()}
          onClick={() => void task.run(() => dismissSuggestion(props.suggestion.id), props.reload)}
        >
          Dismiss
        </Button>
      </div>
      <ErrorText>{task.error()}</ErrorText>
    </ListItem>
  );
}
