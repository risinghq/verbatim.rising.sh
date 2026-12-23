import { For } from "solid-js";
import { splitByRanges } from "../lib/textRange";

/** A transcript line with one noted stretch marked. */
export function MarkedLine(props: { text: string; start: number | null; end: number | null }) {
  const pieces = () =>
    splitByRanges(
      props.text,
      props.start === null || props.end === null ? [] : [{ start: props.start, end: props.end }],
    );
  return (
    <For each={pieces()}>
      {(piece) => (piece.covering.length > 0 ? <mark>{piece.text}</mark> : piece.text)}
    </For>
  );
}
