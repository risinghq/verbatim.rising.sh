import { For, Show } from "solid-js";
import type { ScoreView } from "@verbatim/contract";
import { createTask } from "../lib/data";
import { formatDuration } from "../lib/format";
import { scoreTone } from "../lib/labels";
import { createRecorder, MAX_TAKE_MS } from "../lib/recorder";
import { Badge, ErrorText } from "../ui";

/** A saved recording of the student: a retry of a note or a practice take on the agenda. */
export type SavedTake = {
  id: string;
  url: string;
  durationMs: number;
  recordedBy: string;
  score: ScoreView | null;
};

/** Record, listen back, then keep or discard. */
export function TakeRecorder(props: {
  label: string;
  maxMs?: number;
  save: (blob: Blob, durationMs: number) => Promise<unknown>;
  onSaved: () => void;
}) {
  const recorder = createRecorder(() => props.maxMs ?? MAX_TAKE_MS);
  const saving = createTask();
  const saved = () => {
    recorder.discard();
    props.onSaved();
  };

  return (
    <>
      <Show
        when={recorder.supported}
        fallback={<p class="muted">This browser cannot record from the microphone.</p>}
      >
        <Show
          when={recorder.take()}
          fallback={
            <div class="row">
              <button
                type="button"
                class="button"
                data-recording={recorder.recording()}
                onClick={() => recorder.toggle()}
              >
                {recorder.recording() ? `Stop · ${formatDuration(recorder.elapsedMs())}` : props.label}
              </button>
            </div>
          }
        >
          {(take) => (
            <div class="row wrap">
              <audio src={take().url} controls />
              <button
                type="button"
                class="button primary"
                disabled={saving.busy()}
                onClick={() => void saving.run(() => props.save(take().blob, take().durationMs), saved)}
              >
                Keep take
              </button>
              <button
                type="button"
                class="button quiet"
                disabled={saving.busy()}
                onClick={() => recorder.discard()}
              >
                Discard
              </button>
            </div>
          )}
        </Show>
      </Show>
      <ErrorText>{recorder.error() ?? saving.error()}</ErrorText>
    </>
  );
}

/** A saved take with its score. */
export function TakeRow(props: {
  take: SavedTake;
  canDelete: boolean;
  remove: () => Promise<unknown>;
  onRemoved: () => void;
}) {
  const removing = createTask();
  const complete = () => (props.take.score?.status === "complete" ? props.take.score : null);

  return (
    <li class="list-row align-start">
      <span class="list-main">
        <audio src={props.take.url} controls preload="none" />
        <Show when={props.take.score?.status === "scoring"}>
          <span class="muted">Scoring the take…</span>
        </Show>
        <Show when={props.take.score?.status === "failed"}>
          <ErrorText>{props.take.score?.error ?? "Scoring failed."}</ErrorText>
        </Show>
        <Show when={complete()?.transcript}>
          {(transcript) => <span class="muted">Heard: {transcript()}</span>}
        </Show>
        <Show when={complete()?.words.length}>
          <span class="misses">
            <For each={complete()?.words}>
              {(word) => (
                <span class="miss">
                  {word.expected} → {word.heard || "nothing"}
                </span>
              )}
            </For>
          </span>
        </Show>
        <ErrorText>{removing.error()}</ErrorText>
      </span>
      <span class="row">
        {/* A score of 0 still shows. */}
        <Show when={typeof complete()?.score === "number"}>
          <Badge tone={scoreTone(complete()?.score ?? 0)}>{Math.round(complete()?.score ?? 0)}</Badge>
        </Show>
        <span class="muted">{formatDuration(props.take.durationMs)}</span>
        <Show when={props.canDelete}>
          <button
            type="button"
            class="button quiet danger"
            disabled={removing.busy()}
            onClick={() =>
              void removing.run(
                () => props.remove(),
                () => props.onRemoved(),
              )
            }
          >
            Delete
          </button>
        </Show>
      </span>
    </li>
  );
}

/** True while any take waits on the scorer, so the page polls. */
export const isScoring = (takes: SavedTake[]) => takes.some((take) => take.score?.status === "scoring");
