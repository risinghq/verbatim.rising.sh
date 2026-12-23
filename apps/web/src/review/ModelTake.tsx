import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { MAX_MODEL_TAKE_MS, type AnnotationView } from "@verbatim/contract";
import { removeModelTake } from "../data/study";
import { saveModelTake } from "../lib/api";
import { createTask } from "../lib/data";
import { formatDuration } from "../lib/format";
import { createRecorder } from "../lib/recorder";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import styles from "./ModelTake.module.css";

/** The saved recording of how the note's words should sound, for both people. */
export function ModelPlayer(props: { note: Pick<AnnotationView, "model" | "authorName">; intro?: string }) {
  return (
    <Show when={props.note.model}>
      {(model) => (
        <div class={["row wrap", styles.take]}>
          <span class="muted">
            {props.intro ?? "Said"} by {props.note.authorName ?? "your partner"}:
          </span>
          <audio src={model().url} controls preload="none" />
        </div>
      )}
    </Show>
  );
}

/** The author's record, preview, keep and remove buttons, placed in the note's action row. */
export function ModelTakeActions(props: {
  note: AnnotationView;
  reload: () => void;
  /** The note's own Edit button, which leads the row. */
  edit: JSX.Element;
}) {
  const recorder = createRecorder(() => MAX_MODEL_TAKE_MS);
  const task = createTask();
  const changed = () => {
    recorder.discard();
    props.reload();
  };

  return (
    <>
      <Show
        when={recorder.take()}
        fallback={
          <div class="row wrap">
            {props.edit}
            <Show when={recorder.supported}>
              <Button
                variant={recorder.recording() ? "recording" : "quiet"}
                size="small"
                title={`Record the words as they should sound, up to ${MAX_MODEL_TAKE_MS / 1000} seconds`}
                onClick={() => recorder.toggle()}
              >
                {recorder.recording()
                  ? `Stop · ${formatDuration(recorder.elapsedMs())}`
                  : props.note.model
                    ? "Re-record"
                    : "Record how to say it"}
              </Button>
            </Show>
            <Show when={props.note.model && !recorder.recording()}>
              <Button
                variant="quiet-danger"
                size="small"
                disabled={task.busy()}
                onClick={() => void task.run(() => removeModelTake(props.note.id), changed)}
              >
                Remove audio
              </Button>
            </Show>
          </div>
        }
      >
        {(take) => (
          <div class={["row wrap", styles.take]}>
            <audio src={take().url} controls />
            <Button
              variant="primary"
              size="small"
              disabled={task.busy()}
              onClick={() =>
                void task.run(() => saveModelTake(props.note.id, take().blob, take().durationMs), changed)
              }
            >
              Keep recording
            </Button>
            <Button variant="quiet" size="small" disabled={task.busy()} onClick={() => recorder.discard()}>
              Discard
            </Button>
          </div>
        )}
      </Show>
      <ErrorText>{recorder.error() ?? task.error()}</ErrorText>
    </>
  );
}
