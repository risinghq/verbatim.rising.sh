import { For, Show } from "solid-js";
import type { Grade } from "../shared/scheduling";
import { GRADES } from "../lib/labels";
import { Button } from "../ui/Button";
import styles from "./Grades.module.css";

/** The four grades of a card. A page that takes the number keys names them on the buttons. */
export function Grades(props: {
  disabled: boolean;
  keys?: boolean;
  /** When the card would come back after this grade. */
  interval?: (grade: Grade) => string | null;
  onGrade: (grade: Grade) => void;
}) {
  return (
    <div class={styles.grid}>
      <For each={GRADES}>
        {(option) => (
          <Button
            class={styles.grade}
            title={option.hint}
            disabled={props.disabled}
            onClick={() => props.onGrade(option.grade)}
          >
            <span>
              {option.label}
              <Show when={props.keys}>
                {" "}
                <kbd>{option.key}</kbd>
              </Show>
            </span>
            <Show when={props.interval?.(option.grade)}>
              {(interval) => <span class={styles.interval}>{interval()}</span>}
            </Show>
          </Button>
        )}
      </For>
    </div>
  );
}
