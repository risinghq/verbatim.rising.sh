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

/** An item laid out as a row: `ListMain` first, then a `ListAction` at its end. */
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

/** A button or badges at the end of a row, level with the first line of its text. */
export function ListAction(props: RowProps) {
  return <span class={[styles.action, props.class]}>{props.children}</span>;
}

/** What a row is called. */
export function ListTitle(props: RowProps) {
  return <span class={[styles.title, props.class]}>{props.children}</span>;
}

/** What is said under a row's title. */
export function ListDetail(props: RowProps) {
  return <span class={[styles.detail, props.class]}>{props.children}</span>;
}

/** The part of a `details` item that shows while it is closed. It is as wide as the row. */
export function ListSummary(props: RowProps) {
  return <summary class={[styles.summary, props.class]}>{props.children}</summary>;
}

/** An item whose parts stack. */
export function ListItem(props: RowProps) {
  return <li class={[styles.item, props.class]}>{props.children}</li>;
}
