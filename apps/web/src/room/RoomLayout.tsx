import type { JSX } from "@solidjs/web";
import styles from "./RoomLayout.module.css";

/** The page beside the call, or under it on a phone. `stage` receives the element the call fills. */
export function RoomLayout(props: { stage: (element: HTMLDivElement) => void; children: JSX.Element }) {
  return (
    <div class={styles.layout}>
      <div class={styles.stage} ref={props.stage} />
      {props.children}
    </div>
  );
}
