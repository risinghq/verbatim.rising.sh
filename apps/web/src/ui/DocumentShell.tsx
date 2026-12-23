import type { JSX } from "@solidjs/web";
import { Brand } from "./Brand";
import styles from "./DocumentShell.module.css";

/** The frame of a page that needs no account. */
export function DocumentShell(props: { children: JSX.Element }) {
  return (
    <div class={styles.shell}>
      <header class={styles.bar}>
        <Brand href="/" />
      </header>
      {props.children}
    </div>
  );
}
