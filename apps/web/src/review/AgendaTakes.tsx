import { createMemo, For, Show } from "solid-js";
import { readingParts, type AgendaItemView } from "../shared/agenda";
import type { Review } from "../shared/review";
import { MAX_PRACTICE_MS, type PracticeTakeView } from "../shared/takes";
import { removePractice } from "../data/lessons";
import { savePractice } from "../lib/api";
import { count } from "../lib/format";
import { TakeRecorder, TakeRow } from "../components/Takes";
import { List } from "../ui/List";
import styles from "./AgendaTakes.module.css";

type PracticeProps = { item: AgendaItemView; lesson: Review["lesson"]; reload: () => void };

/** Practice is the student's, so the tutor hears the takes and records none. */
const canPractise = ({ viewerRole, readOnly }: Review["lesson"]) => viewerRole === "student" && !readOnly;

/**
 * Each part of the reading with its own recorder, since each take is scored
 * against one part. Takes on text the item no longer holds stay listed apart.
 */
export function ReadingPractice(props: PracticeProps) {
  const parts = createMemo(() => readingParts(props.item.body ?? ""));
  const earlier = createMemo(() => {
    const current = parts();
    return props.item.takes.filter(
      (take) => take.expectedText !== null && !current.includes(take.expectedText),
    );
  });
  return (
    <div class="stack-sm">
      <For each={parts()} keyed={false}>
        {(part, index) => (
          <section class="stack-sm">
            <p class={styles.part}>{part()}</p>
            <Show when={canPractise(props.lesson)}>
              <TakeRecorder
                label={parts().length === 1 ? "Record yourself reading it" : "Record this part"}
                maxMs={MAX_PRACTICE_MS}
                save={(blob, durationMs) => savePractice(props.item.id, blob, durationMs, index)}
                onSaved={props.reload}
              />
            </Show>
            <PracticeTakes
              takes={props.item.takes.filter((take) => take.expectedText === part())}
              viewerId={props.lesson.viewerId}
              reload={props.reload}
            />
          </section>
        )}
      </For>
      <Show when={earlier().length > 0}>
        <section class="stack-sm">
          <h3 class="muted">Takes on an earlier version</h3>
          <PracticeTakes takes={earlier()} viewerId={props.lesson.viewerId} reload={props.reload} />
        </section>
      </Show>
    </div>
  );
}

/** A topic take is free speech, so it is kept for listening and never scored. */
export function TopicPractice(props: PracticeProps) {
  return (
    <div class="stack-sm">
      <Show when={canPractise(props.lesson)}>
        <TakeRecorder
          label="Record yourself talking about it"
          maxMs={MAX_PRACTICE_MS}
          save={(blob, durationMs) => savePractice(props.item.id, blob, durationMs)}
          onSaved={props.reload}
        />
      </Show>
      <PracticeTakes takes={props.item.takes} viewerId={props.lesson.viewerId} reload={props.reload} />
    </div>
  );
}

type TakesProps = { takes: PracticeTakeView[]; viewerId: string; reload: () => void };

/** The newest take, with the ones before it folded away. */
function PracticeTakes(props: TakesProps) {
  const before = () => props.takes.slice(0, -1).toReversed();
  return (
    <>
      <TakeList {...props} takes={props.takes.slice(-1)} />
      <Show when={before().length > 0}>
        <details>
          <summary class="muted">{count(before().length, "take")} before it</summary>
          <TakeList {...props} takes={before()} />
        </details>
      </Show>
    </>
  );
}

function TakeList(props: TakesProps) {
  return (
    <Show when={props.takes.length > 0}>
      <List>
        <For each={props.takes} keyed={(take) => take.id}>
          {(take) => (
            <TakeRow
              take={take()}
              canDelete={take().recordedBy === props.viewerId}
              remove={() => removePractice(take().id)}
              onRemoved={props.reload}
            />
          )}
        </For>
      </List>
    </Show>
  );
}
