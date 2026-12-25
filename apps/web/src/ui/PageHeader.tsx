import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ChevronLeft } from "@lucide/solid";
import { LinkButton } from "./Button";
import styles from "./PageHeader.module.css";

/** A page's title bar. A page under another one names it in `back`. */
export function PageHeader(props: {
  title: string;
  back?: { href: string; label: string };
  /** Said beside the title, or under it where the bar is narrow. */
  detail?: string;
  /** A status that stands beside the title. */
  mark?: JSX.Element;
  /** The title is cut where it does not fit, for a bar whose height must hold still. */
  oneLine?: boolean;
  /** On a narrow screen the bar scrolls away, for a page that keeps a bar of its own in reach. */
  scrolls?: boolean;
  /** The page has panes side by side, so it takes the whole width. */
  wide?: boolean;
  children?: JSX.Element;
}) {
  return (
    <header class={[styles.header, props.scrolls && styles.scrolls]} data-wide={props.wide ? "" : undefined}>
      <Show when={props.back}>
        {(back) => (
          <LinkButton
            variant="quiet"
            class={styles.back}
            href={back().href}
            aria-label={`Back to ${back().label}`}
            title={`Back to ${back().label}`}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </LinkButton>
        )}
      </Show>
      <div class={[styles.title, props.oneLine && styles.oneLine]}>
        <h1 title={props.oneLine ? props.title : undefined}>{props.title}</h1>
        {props.mark}
        <Show when={props.detail}>{(detail) => <span class="muted">{detail()}</span>}</Show>
      </div>
      {props.children}
    </header>
  );
}
