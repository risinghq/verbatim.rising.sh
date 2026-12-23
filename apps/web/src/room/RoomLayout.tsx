import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import styles from "./RoomLayout.module.css";

/** The page beside the call, or under it on a phone. `stage` receives the element the call fills. */
export function RoomLayout(props: {
  stage: (element: HTMLDivElement) => void;
  joining: boolean;
  children: JSX.Element;
}) {
  return (
    <div class={styles.layout}>
      <div class={styles.call}>
        <Show when={props.joining}>
          <p class="muted" role="status">
            Joining the call. If your browser asks for the microphone and camera, allow them.
          </p>
        </Show>
        <div class={styles.stage} ref={props.stage} />
      </div>
      {props.children}
    </div>
  );
}
