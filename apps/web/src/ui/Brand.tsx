import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import styles from "./Brand.module.css";

/** The product's name, as a link where it leads somewhere. */
export function Brand(props: { href?: string; class?: JSX.ClassValue }) {
  const name = (
    <>
      <span class={styles.mark} aria-hidden="true">
        V
      </span>
      Verbatim
    </>
  );
  return (
    <Show when={props.href} fallback={<p class={[styles.brand, props.class]}>{name}</p>}>
      {(href) => (
        <a href={href()} class={[styles.brand, styles.link, props.class]}>
          {name}
        </a>
      )}
    </Show>
  );
}
