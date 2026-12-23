import { createSignal, onSettled, Show } from "solid-js";
import { OUTDATED_EVENT } from "../lib/api";
import { Button } from "../ui/Button";
import styles from "./OutdatedNotice.module.css";

/** Offers the reload and never does it alone: a reload stops a recording and a shared Zoom tab. */
export function OutdatedNotice() {
  const [outdated, setOutdated] = createSignal(false);
  const show = () => setOutdated(true);
  onSettled(() => {
    window.addEventListener(OUTDATED_EVENT, show);
    return () => window.removeEventListener(OUTDATED_EVENT, show);
  });
  return (
    <div role="status">
      <Show when={outdated()}>
        <div class={styles.notice}>
          <p>Verbatim was updated.</p>
          <Button variant="primary" size="small" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </div>
      </Show>
    </div>
  );
}
