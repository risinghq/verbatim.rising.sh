import type { JSX } from "@solidjs/web";
import { Brand } from "./Brand";
import styles from "./DocumentShell.module.css";

/** The frame of a page outside the app's menu: setup, a guest's lesson, a document. */
export function DocumentShell(props: {
  /** What the bar holds across from the name. */
  aside?: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <div class={styles.shell}>
      <header class={styles.bar}>
        <Brand href="/" />
        {props.aside}
      </header>
      {props.children}
    </div>
  );
}

/** The one column such a page reads in. `wide` is for long text. */
export function DocumentColumn(props: { wide?: boolean; class?: JSX.ClassValue; children: JSX.Element }) {
  return <div class={[styles.column, props.wide && styles.wide, props.class]}>{props.children}</div>;
}
