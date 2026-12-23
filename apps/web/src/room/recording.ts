import { createSignal, onCleanup } from "solid-js";
import { startRoomRecording } from "../data/rooms";

const RETRY_MS = 3000;

/**
 * Starts the recording of a lesson in our own call, and tries until it holds or
 * the page leaves: a lesson that was not recorded cannot be recovered. A repeat
 * is safe, since the server keeps the first recording.
 */
export function createRecording() {
  const [on, setOn] = createSignal(false);
  const [error, setError] = createSignal<string>();
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    attempt++;
    clearTimeout(timer);
  };

  const start = (lessonId: string) => {
    stop();
    const mine = attempt;
    const tryOnce = async () => {
      try {
        await startRoomRecording(lessonId);
        if (mine !== attempt) return;
        setOn(true);
        setError(undefined);
      } catch (cause) {
        if (mine !== attempt) return;
        console.error("The recording did not start", cause);
        // The other person's browser may have started it, so this cannot say that nothing records.
        setError("This lesson may not be recording. Trying again…");
        timer = setTimeout(() => void tryOnce(), RETRY_MS);
      }
    };
    void tryOnce();
  };

  onCleanup(stop);
  return { on, error, start };
}
