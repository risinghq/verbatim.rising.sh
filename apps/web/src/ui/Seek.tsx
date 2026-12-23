import styles from "./Seek.module.css";

/** The place in a recording, to drag to another one. */
export function Seek(props: {
  positionMs: number;
  lengthMs: number;
  /** What it moves through, for a screen reader: "take" is read as "Position in the take". */
  name: string;
  disabled?: boolean;
  onSeek: (ms: number) => void;
}) {
  const length = () => Math.max(props.lengthMs, 1);
  const position = () => Math.min(Math.max(props.positionMs, 0), length());
  return (
    <input
      type="range"
      class={styles.seek}
      style={{ "--played": `${(position() / length()) * 100}%` }}
      min={0}
      max={length()}
      step={100}
      value={position()}
      disabled={props.disabled}
      aria-label={`Position in the ${props.name}`}
      onInput={(event) => props.onSeek(Number(event.currentTarget.value))}
    />
  );
}
