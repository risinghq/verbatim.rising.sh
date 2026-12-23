import type { JSX } from "@solidjs/web";
import styles from "./RoomLayout.module.css";

/** The page beside the call, or under it on a phone. */
export function RoomLayout(props: { call: JSX.Element; children: JSX.Element }) {
  return (
    <div class={styles.layout}>
      <div class={styles.call}>{props.call}</div>
      {props.children}
    </div>
  );
}
