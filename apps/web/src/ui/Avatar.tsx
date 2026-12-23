import { createSignal, Show } from "solid-js";
import styles from "./Avatar.module.css";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");

/** The Google photo, or the person's initials without one or when it fails to load. */
export function Avatar(props: { name: string; picture: string | null; large?: boolean }) {
  const [broken, setBroken] = createSignal<string | null>(null);
  const photo = () => (props.picture === broken() ? null : props.picture);
  const look = () => [styles.avatar, props.large && styles.large];
  return (
    <Show
      when={photo()}
      fallback={
        <span class={look()} aria-hidden="true">
          {initials(props.name)}
        </span>
      }
    >
      {(src) => (
        <img
          class={look()}
          src={src()}
          alt=""
          referrerpolicy="no-referrer"
          onError={() => setBroken(props.picture)}
        />
      )}
    </Show>
  );
}
