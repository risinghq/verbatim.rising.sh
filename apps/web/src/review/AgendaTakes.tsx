import { createMemo, For, Show } from "solid-js";
import { readingParts, type AgendaItemView } from "../shared/agenda";
import type { Review } from "../shared/review";
import { MAX_PRACTICE_MS } from "../shared/takes";
import { saveAgendaTake } from "../lib/api";
import { TakeRecorder, Takes } from "../components/Takes";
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
    <div class={styles.parts}>
      <For each={parts()} keyed={false}>
        {(part, index) => {
          const takes = () => props.item.takes.filter((take) => take.expectedText === part());
          return (
            <section class={styles.part}>
              <p class={styles.passage}>{part()}</p>
              <Takes takes={takes()} viewerId={props.lesson.viewerId} reload={props.reload} />
              <Show when={canPractise(props.lesson)}>
                <TakeRecorder
                  label={takes().length > 0 ? "Read it again" : "Read it aloud"}
                  subject={parts().length > 1 ? `part ${index + 1}` : undefined}
                  maxMs={MAX_PRACTICE_MS}
                  save={(blob, durationMs) => saveAgendaTake(props.item.id, blob, durationMs, index)}
                  onSaved={props.reload}
                />
              </Show>
            </section>
          );
        }}
      </For>
      <Show when={earlier().length > 0}>
        <details>
          <summary class="muted">Takes on an earlier version</summary>
          <Takes takes={earlier()} viewerId={props.lesson.viewerId} reload={props.reload} />
        </details>
      </Show>
    </div>
  );
}

/** A topic take is free speech, so it is kept for listening and never scored. */
export function TopicPractice(props: PracticeProps) {
  return (
    <>
      <Takes takes={props.item.takes} viewerId={props.lesson.viewerId} reload={props.reload} />
      <Show when={canPractise(props.lesson)}>
        <TakeRecorder
          label={props.item.takes.length > 0 ? "Record again" : "Record"}
          subject={props.item.text}
          maxMs={MAX_PRACTICE_MS}
          save={(blob, durationMs) => saveAgendaTake(props.item.id, blob, durationMs)}
          onSaved={props.reload}
        />
      </Show>
    </>
  );
}
