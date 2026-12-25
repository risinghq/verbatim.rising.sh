import { omit } from "solid-js";
import type { JSX } from "@solidjs/web";

/** A native select in the box that draws its chevron. `class` lays out the box. */
export function Select(props: JSX.SelectHTMLAttributes<HTMLSelectElement>) {
  const rest = omit(props, "class");
  return (
    <div data-slot="native-select" class={props.class}>
      <select data-slot="input" {...rest} />
    </div>
  );
}
