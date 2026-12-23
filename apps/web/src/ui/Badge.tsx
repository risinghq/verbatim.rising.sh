import type { JSX } from "@solidjs/web";
import type { Tone } from "../lib/labels";
import styles from "./Badge.module.css";

export function Badge(props: { tone?: Tone; title?: string; children: JSX.Element }) {
  return (
    <span class={styles.badge} data-tone={props.tone} title={props.title}>
      {props.children}
    </span>
  );
}
