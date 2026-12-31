import { Show } from "solid-js";
import Mic from "@lucide/solid/icons/mic";
import { MAX_MODEL_TAKE_MS, type AnnotationView } from "../shared/notes";
import { removeModelTake } from "../data/study";
import { saveModelTake } from "../lib/api";
import { createTask } from "../lib/data";
import { formatDuration } from "../lib/format";
import { createRecorder } from "../lib/recorder";
import { Button } from "../ui/Button";
import { Clip } from "../ui/Clip";
import { ErrorText } from "../ui/ErrorText";

/** The saved recording of how the note's words should sound, for both people. */
export function ModelPlayer(props: { note: Pick<AnnotationView, "model"> }) {
  return (
    <Show when={props.note.model}>
      {(model) => (
        <div>
          <Clip
            src={model().url}
            durationMs={model().durationMs}
            label="How to say it"
            name="recording of how to say it"
          />
        </div>
      )}
    </Show>
  );
}

/** Records how to say the note's words, in its author's edit form. A kept recording saves at once. */
export function ModelRecorder(props: { note: AnnotationView; reload: () => void }) {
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
            <Show when={!recorder.recording()}>
              <ModelPlayer note={props.note} />
            </Show>
            <Show when={recorder.supported}>
              <Button
                variant={recorder.recording() ? "recording" : undefined}
                title={`Record the words as they should sound, up to ${MAX_MODEL_TAKE_MS / 1000} seconds`}
                onClick={() => recorder.toggle()}
              >
                <Show
                  when={recorder.recording()}
                  fallback={
                    <>
                      <Mic size={14} aria-hidden="true" />
                      {props.note.model ? "Record again" : "Record how to say it"}
                    </>
                  }
                >
                  <span class="tabular">Stop · {formatDuration(recorder.elapsedMs())}</span>
                </Show>
              </Button>
            </Show>
            <Show when={props.note.model && !recorder.recording()}>
              <Button
                variant="quiet-danger"
                disabled={task.busy()}
                onClick={() => void task.run(() => removeModelTake(props.note.id), changed)}
              >
                Remove recording
              </Button>
            </Show>
          </div>
        }
      >
        {(take) => (
          <div class="row wrap">
            <Clip src={take().url} durationMs={take().durationMs} name="new recording" />
            <Button
              disabled={task.busy()}
              onClick={() =>
                void task.run(() => saveModelTake(props.note.id, take().blob, take().durationMs), changed)
              }
            >
              Keep recording
            </Button>
            <Button variant="quiet" disabled={task.busy()} onClick={() => recorder.discard()}>
              Discard
            </Button>
          </div>
        )}
      </Show>
      <ErrorText>{recorder.error() ?? task.error()}</ErrorText>
    </>
  );
}
