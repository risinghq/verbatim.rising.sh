import styles from "./RecMark.module.css";

/** Says the page is recording. `title` says what it records. */
export function RecMark(props: { title: string }) {
  return (
    <span class={styles.mark} title={props.title}>
      REC
    </span>
  );
}
