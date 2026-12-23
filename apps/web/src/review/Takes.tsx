import { For, Show } from "solid-js";
import type { ScoreView } from "@verbatim/contract";
import { createTask } from "../lib/data";
import { formatDuration } from "../lib/format";
import { scoreTone } from "../lib/labels";
import { createRecorder, MAX_TAKE_MS } from "../lib/recorder";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import { ListMain, ListRow } from "../ui/List";
import styles from "./Takes.module.css";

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
              <Button
                variant={recorder.recording() ? "recording" : undefined}
                onClick={() => recorder.toggle()}
              >
                {recorder.recording() ? `Stop · ${formatDuration(recorder.elapsedMs())}` : props.label}
              </Button>
            </div>
          }
        >
          {(take) => (
            <div class="row wrap">
              <audio class={styles.audio} src={take().url} controls />
              <Button
                variant="primary"
                disabled={saving.busy()}
                onClick={() => void saving.run(() => props.save(take().blob, take().durationMs), saved)}
              >
                Keep take
              </Button>
              <Button variant="quiet" disabled={saving.busy()} onClick={() => recorder.discard()}>
                Discard
              </Button>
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
    <ListRow align="start" class={styles.row}>
      <ListMain class={styles.main}>
        <audio class={styles.audio} src={props.take.url} controls preload="none" />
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
          <span class={styles.misses}>
            <For each={complete()?.words}>
              {(word) => (
                <span class={styles.miss}>
                  {word.expected} → {word.heard || "nothing"}
                </span>
              )}
            </For>
          </span>
        </Show>
        <ErrorText>{removing.error()}</ErrorText>
      </ListMain>
      <span class="row">
        {/* A score of 0 still shows. */}
        <Show when={typeof complete()?.score === "number"}>
          <Badge tone={scoreTone(complete()?.score ?? 0)}>{Math.round(complete()?.score ?? 0)}</Badge>
        </Show>
        <span class="muted">{formatDuration(props.take.durationMs)}</span>
        <Show when={props.canDelete}>
          <Button
            variant="quiet-danger"
            disabled={removing.busy()}
            onClick={() =>
              void removing.run(
                () => props.remove(),
                () => props.onRemoved(),
              )
            }
          >
            Delete
          </Button>
        </Show>
      </span>
    </ListRow>
  );
}

/** True while any take waits on the scorer, so the page polls. */
export const isScoring = (takes: SavedTake[]) => takes.some((take) => take.score?.status === "scoring");
