import { Show } from "solid-js";
import type { AnnotationType } from "@verbatim/contract";
import { NOTE_TYPES } from "../lib/labels";
import { SyllableMarks } from "../review/Syllables";
import styles from "./CardAnswer.module.css";

type Answer = { syllables: string | null; correction: string | null; note: string };

/** What a card's back says: the syllables, the better wording and the note, each when there is one. */
export function CardAnswer(props: { type: AnnotationType; answer: Answer }) {
  return (
    <>
      <Show when={props.answer.syllables}>
        {(syllables) => (
          <p class={styles.wording}>
            <SyllableMarks value={syllables()} tone={NOTE_TYPES[props.type].tone} />
          </p>
        )}
      </Show>
      <Show when={props.answer.correction}>
        {(correction) => (
          <p class={styles.wording}>
            <span class="muted">Say:</span> “{correction()}”
          </p>
        )}
      </Show>
      <Show when={props.answer.note}>{(note) => <p class={styles.note}>{note()}</p>}</Show>
    </>
  );
}
