import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import Pencil from "@lucide/solid/icons/pencil";
import { LinkButton } from "./Button";
import styles from "./PageHeader.module.css";

/** A page's title bar. A page under another one names it in `back`. */
export function PageHeader(props: {
  title: string;
  back?: { href: string; label: string };
  /** Said beside the title, or under it where the bar is narrow. */
  detail?: JSX.Element;
  /** Makes the title the button that renames what the page shows. */
  onRename?: () => void;
  /** Takes the place of the title while it is renamed. */
  editor?: JSX.Element;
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
        <Show
          when={props.editor}
          fallback={
            <h1 title={props.oneLine ? props.title : undefined}>
              <Show when={props.onRename} fallback={props.title}>
                <button type="button" class={styles.rename} title="Rename" onClick={() => props.onRename?.()}>
                  {props.title}
                  <Pencil size={14} aria-hidden="true" />
                </button>
              </Show>
            </h1>
          }
        >
          {(editor) => <>{editor()}</>}
        </Show>
        {props.mark}
        <Show when={props.detail}>
          {(detail) => <span class={["muted", styles.detail]}>{detail()}</span>}
        </Show>
      </div>
      {props.children}
    </header>
  );
}
