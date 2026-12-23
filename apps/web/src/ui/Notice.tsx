import type { JSX } from "@solidjs/web";
import styles from "./Notice.module.css";

/** Something the reader should know about the page, above what it holds. */
export function Notice(props: { class?: JSX.ClassValue; children: JSX.Element }) {
  return <div class={[styles.notice, props.class]}>{props.children}</div>;
}
