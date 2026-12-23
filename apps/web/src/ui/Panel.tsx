import { dynamic, type JSX } from "@solidjs/web";
import { omit } from "solid-js";
import styles from "./Panel.module.css";

type Props = {
  as?: "section" | "article" | "form";
  padding?: "large";
  tone?: "danger";
} & JSX.HTMLAttributes<HTMLElement>;

/** A bordered card. */
export function Panel(props: Props) {
  const rest = omit(props, "as", "padding", "tone", "class");
  const Tag = dynamic(() => props.as ?? "div");
  return (
    <Tag
      {...rest}
      class={[
        styles.panel,
        props.padding === "large" && styles.large,
        props.tone === "danger" && styles.danger,
        props.class,
      ]}
    />
  );
}
