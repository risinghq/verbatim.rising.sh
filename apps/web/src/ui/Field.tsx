import type { JSX } from "@solidjs/web";
import styles from "./Field.module.css";

/** A control under its label. */
export function Field(props: { label: string; grow?: boolean; children: JSX.Element }) {
  return (
    <label data-slot="field" class={[styles.field, props.grow && styles.grow]}>
      <span data-slot="field-label">{props.label}</span>
      {props.children}
    </label>
  );
}
