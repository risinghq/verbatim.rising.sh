import { FormField } from "@risinghq/ui/solid/field";
import type { JSX } from "@solidjs/web";
import styles from "./Field.module.css";

/** A control of the kit under its label. */
export function Field(props: { label: string; grow?: boolean; children: JSX.Element }) {
  return (
    <FormField label={props.label} class={props.grow ? styles.grow : undefined}>
      {props.children}
    </FormField>
  );
}
