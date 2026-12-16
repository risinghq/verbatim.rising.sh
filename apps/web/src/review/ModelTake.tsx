import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { MAX_MODEL_TAKE_MS, type AnnotationView } from "@verbatim/contract";
import { removeModelTake } from "../data/study";
import { saveModelTake } from "../lib/api";
import { createTask } from "../lib/data";
import { formatDuration } from "../lib/format";
import { createRecorder } from "../lib/recorder";
import { ErrorText } from "../ui";

/** The saved recording of how the note's words should sound, for both people. */
export function ModelPlayer(props: { note: Pick<AnnotationView, "model" | "authorName">; intro?: string }) {
  return (
    <Show when={props.note.model}>
      {(model) => (
        <div class="row wrap model-take">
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
  /** The note's own Edit and Delete buttons, which frame the recording buttons. */
  edit: JSX.Element;
  remove: JSX.Element;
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
              <button
                type="button"
                class="button quiet small"
                data-recording={recorder.recording()}
                title={`Record the words as they should sound, up to ${MAX_MODEL_TAKE_MS / 1000} seconds`}
                onClick={() => recorder.toggle()}
              >
                {recorder.recording()
                  ? `Stop · ${formatDuration(recorder.elapsedMs())}`
                  : props.note.model
                    ? "Record again"
                    : "Record how to say it"}
              </button>
            </Show>
            <Show when={props.note.model && !recorder.recording()}>
              <button
                type="button"
                class="button quiet small danger"
                disabled={task.busy()}
                onClick={() => void task.run(() => removeModelTake(props.note.id), changed)}
              >
                Remove recording
              </button>
            </Show>
            {props.remove}
          </div>
        }
      >
        {(take) => (
          <div class="row wrap model-take">
            <audio src={take().url} controls />
            <button
              type="button"
              class="button primary small"
              disabled={task.busy()}
              onClick={() =>
                void task.run(() => saveModelTake(props.note.id, take().blob, take().durationMs), changed)
              }
            >
              Keep recording
            </button>
            <button
              type="button"
              class="button quiet small"
              disabled={task.busy()}
              onClick={() => recorder.discard()}
            >
              Discard
            </button>
          </div>
        )}
      </Show>
      <ErrorText>{recorder.error() ?? task.error()}</ErrorText>
    </>
  );
}
