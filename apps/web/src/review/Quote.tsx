import { MarkedLine } from "../ui/MarkedLine";
import styles from "./Quote.module.css";

/** A line of the transcript with its noted words marked. Pressing it shows the line in place. */
export function Quote(props: {
  text: string;
  start: number | null;
  end: number | null;
  onClick: () => void;
}) {
  return (
    <button type="button" class={styles.quote} onClick={() => props.onClick()}>
      <MarkedLine text={props.text} start={props.start} end={props.end} />
    </button>
  );
}
