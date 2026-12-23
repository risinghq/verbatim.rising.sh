import type { JSX } from "@solidjs/web";
import styles from "./BoardPanel.module.css";

type Props = { children: JSX.Element };

/** The large card the pair looks at. `live` reads a new question out where the panel holds nothing else. */
export function BoardPanel(props: Props & { live?: boolean }) {
  return (
    <section class={styles.panel} aria-live={props.live ? "polite" : undefined}>
      {props.children}
    </section>
  );
}

export function BoardQuestion(props: Props) {
  return <p class={styles.question}>{props.children}</p>;
}

/** Stands in the panel while no question is on. */
export function BoardIdle(props: Props) {
  return <p class={styles.idle}>{props.children}</p>;
}

export function BoardHeading(props: Props) {
  return <h2 class={styles.heading}>{props.children}</h2>;
}
