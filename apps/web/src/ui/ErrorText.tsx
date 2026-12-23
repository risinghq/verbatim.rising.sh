import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import styles from "./ErrorText.module.css";

export function ErrorText(props: { children: JSX.Element }) {
  return (
    <Show when={props.children}>
      {(text) => (
        <p class={styles.error} role="alert">
          {text()}
        </p>
      )}
    </Show>
  );
}
