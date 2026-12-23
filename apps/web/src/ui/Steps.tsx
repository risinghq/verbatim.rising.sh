import type { JSX } from "@solidjs/web";
import styles from "./Steps.module.css";

/** Numbered steps. Each `li` holds a title and a line under it, or one element. */
export function Steps(props: { children: JSX.Element }) {
  return <ol class={styles.steps}>{props.children}</ol>;
}
