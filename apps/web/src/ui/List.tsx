import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import styles from "./List.module.css";

/** A bordered list. Its children are `li` elements, with a line between them. */
export function List(props: { ordered?: boolean; children: JSX.Element }) {
  return (
    <Show when={props.ordered} fallback={<ul class={styles.list}>{props.children}</ul>}>
      <ol class={styles.list}>{props.children}</ol>
    </Show>
  );
}

type RowProps = { class?: JSX.ClassValue; children: JSX.Element };

/** An item laid out as a row: `ListMain` first, then what belongs at its end. */
export function ListRow(props: RowProps & { align?: "start" }) {
  return <li class={[styles.row, props.align === "start" && styles.start, props.class]}>{props.children}</li>;
}

/** An item that leads somewhere, the whole row being the link. */
export function ListLink(props: RowProps & { href: string }) {
  return (
    <li>
      <a href={props.href} class={[styles.row, styles.link, props.class]}>
        {props.children}
      </a>
    </li>
  );
}

/** The text of a row, which takes the width the rest leaves. */
export function ListMain(props: RowProps) {
  return <div class={[styles.main, props.class]}>{props.children}</div>;
}

/** An item whose parts stack. */
export function ListItem(props: RowProps) {
  return <li class={[styles.item, props.class]}>{props.children}</li>;
}
