import { For, Show } from "solid-js";
import Mic from "@lucide/solid/icons/mic";
import Trash from "@lucide/solid/icons/trash";
import type { TakeView } from "../shared/takes";
import { removeTake } from "../data/study";
import { createTask } from "../lib/data";
import { count, formatDuration } from "../lib/format";
import { scoreTone } from "../lib/labels";
import { createRecorder, MAX_TAKE_MS } from "../lib/recorder";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Clip } from "../ui/Clip";
import { ErrorText } from "../ui/ErrorText";
import styles from "./Takes.module.css";

/** Record, listen back, then keep or discard. */
export function TakeRecorder(props: {
  label: string;
  /** What is recorded, for a screen reader, on a page with several recorders. */
  subject?: string;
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
                aria-label={
                  props.subject && !recorder.recording() ? `${props.label}: ${props.subject}` : undefined
                }
                onClick={() => recorder.toggle()}
              >
                <Show
                  when={recorder.recording()}
                  fallback={
                    <>
                      <Mic size={14} aria-hidden="true" />
                      <span>{props.label}</span>
                    </>
                  }
                >
                  <span class="tabular">Stop · {formatDuration(recorder.elapsedMs())}</span>
                </Show>
              </Button>
            </div>
          }
        >
          {(take) => (
            <div class="row wrap">
              <Clip src={take().url} durationMs={take().durationMs} name="new take" />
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

type TakesProps = { takes: TakeView[]; viewerId: string; reload: () => void };

/** The newest take, with the ones before it folded away. */
export function Takes(props: TakesProps) {
  const before = () => props.takes.slice(0, -1).toReversed();
  return (
    <>
      <TakeList {...props} takes={props.takes.slice(-1)} />
      <Show when={before().length > 0}>
        <details>
          <summary class="muted">{count(before().length, "earlier take")}</summary>
          <TakeList {...props} takes={before()} />
        </details>
      </Show>
    </>
  );
}

function TakeList(props: TakesProps) {
  return (
    <Show when={props.takes.length > 0}>
      <ul class={styles.takes}>
        <For each={props.takes} keyed={(take) => take.id}>
          {(take) => (
            <TakeRow
              take={take()}
              canDelete={take().recordedBy === props.viewerId}
              onRemoved={() => props.reload()}
            />
          )}
        </For>
      </ul>
    </Show>
  );
}

/** A saved take with its score, and the sounds to work on under it. */
function TakeRow(props: { take: TakeView; canDelete: boolean; onRemoved: () => void }) {
  const removing = createTask();
  const complete = () => (props.take.score?.status === "complete" ? props.take.score : null);
  const remove = () => {
    if (window.confirm("Delete this take?"))
      void removing.run(
        () => removeTake(props.take.id),
        () => props.onRemoved(),
      );
  };

  return (
    <li class={styles.take}>
      <div class="row">
        <Clip quiet src={props.take.url} durationMs={props.take.durationMs} name="take" />
        {/* A score of 0 still shows. */}
        <Show when={typeof complete()?.score === "number"}>
          <Badge tone={scoreTone(complete()?.score ?? 0)} title="Pronunciation score">
            {Math.round(complete()?.score ?? 0)} / 100
          </Badge>
        </Show>
        <Show when={props.take.score?.status === "scoring"}>
          <span class="muted">Scoring…</span>
        </Show>
        <Show when={props.canDelete}>
          <Button
            variant="quiet"
            class="push-end"
            aria-label="Delete the take"
            title="Delete the take"
            disabled={removing.busy()}
            onClick={remove}
          >
            <Trash size={16} aria-hidden="true" />
          </Button>
        </Show>
      </div>
      <Show when={props.take.score?.status === "failed"}>
        <ErrorText>{props.take.score?.error ?? "Scoring failed."}</ErrorText>
      </Show>
      <Show when={complete()?.misses.length}>
        <ul class={styles.misses}>
          <For each={complete()?.misses}>
            {(miss) => (
              <li>
                <b>{miss.word}</b>{" "}
                <span class="muted">
                  {miss.heard === null
                    ? `/${miss.expected}/ was not heard`
                    : `/${miss.expected}/ sounded like /${miss.heard}/`}
                </span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <ErrorText>{removing.error()}</ErrorText>
    </li>
  );
}

/** True while any take waits on the scorer, so the page polls. */
export const isScoring = (takes: TakeView[]) => takes.some((take) => take.score?.status === "scoring");
