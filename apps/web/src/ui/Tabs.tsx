import { For } from "solid-js";
import type { JSX } from "@solidjs/web";
import styles from "./Tabs.module.css";

type Tab<T extends string> = { id: T; label: string };

/** A row of tabs. The caller shows the panel of the current one. */
export function Tabs<T extends string>(props: {
  tabs: readonly Tab<T>[];
  current: T;
  onPick: (id: T) => void;
  class?: JSX.ClassValue;
}) {
  return (
    <div class={[styles.tabs, props.class]} role="tablist">
      <For each={props.tabs} keyed={(tab) => tab.id}>
        {(tab) => (
          <button
            type="button"
            role="tab"
            class={styles.tab}
            aria-selected={props.current === tab().id ? "true" : "false"}
            onClick={() => props.onPick(tab().id)}
          >
            {tab().label}
          </button>
        )}
      </For>
    </div>
  );
}
