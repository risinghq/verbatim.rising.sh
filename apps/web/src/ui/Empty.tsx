import type { JSX } from "@solidjs/web";
import styles from "./Empty.module.css";

export function Empty(props: { title: string; children?: JSX.Element }) {
  return (
    <div class={styles.empty}>
      <p class={styles.title}>{props.title}</p>
      {props.children}
    </div>
  );
}
