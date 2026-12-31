import ChevronLeft from "@lucide/solid/icons/chevron-left";
import styles from "./Back.module.css";

export function Back(props: { href: string }) {
  return (
    <a href={props.href} class={styles.back}>
      <ChevronLeft size={14} aria-hidden="true" />
      Back
    </a>
  );
}
