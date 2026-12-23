import type { JSX } from "@solidjs/web";
import { Panel } from "../ui/Panel";
import styles from "./BoardPanel.module.css";

type Props = { children: JSX.Element };

/** The large card the pair looks at. `live` reads a new question out where the panel holds nothing else. */
export function BoardPanel(props: Props & { live?: boolean }) {
  return (
    <Panel as="section" padding="large" class={styles.panel} aria-live={props.live ? "polite" : undefined}>
      {props.children}
    </Panel>
  );
}

export function BoardQuestion(props: Props) {
  return <p class={styles.question}>{props.children}</p>;
}

/** Stands in the panel while no question is on. */
export function BoardIdle(props: Props) {
  return <p class={styles.idle}>{props.children}</p>;
}
