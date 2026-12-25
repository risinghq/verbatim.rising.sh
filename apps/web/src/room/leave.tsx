import { useNavigate } from "@solidjs/router";
import { Show } from "solid-js";
import { endRoom } from "../data/rooms";
import { useAccount } from "../lib/account";
import { createTask } from "../lib/data";
import { Button } from "../ui/Button";

/** How long the last words may hold up the end of a lesson. */
const LAST_WORDS_MS = 10_000;

/**
 * Leaving a lesson for its page: `end` ends it first and tells the other
 * browser; `follow` leaves a lesson that someone else, or the bot, ended.
 * `before` sends what must reach the lesson while it is still open.
 */
export function createEnd(
  lessonId: () => string,
  { before, announce }: { before?: () => Promise<void>; announce?: () => void } = {},
) {
  const navigate = useNavigate();
  const { reload } = useAccount();
  const ending = createTask();
  const follow = (lesson: string) => {
    reload();
    navigate(`/lessons/${lesson}`);
  };
  const end = () => {
    const lesson = lessonId();
    void ending.run(
      async () => {
        const late = new Promise<void>((resolve) => setTimeout(resolve, LAST_WORDS_MS));
        await Promise.race([before?.(), late]);
        return endRoom(lesson);
      },
      () => {
        announce?.();
        follow(lesson);
      },
    );
  };
  return { ending, end, follow };
}

/** Only the tutor ends a lesson. An ended lesson cannot be reopened, so it asks first. */
export function EndButton(props: { busy: boolean; onEnd: () => void }) {
  const { me } = useAccount();
  const end = () => {
    if (window.confirm("End this lesson for both of you?")) props.onEnd();
  };
  return (
    <Show when={me().role === "tutor"}>
      <Button variant="quiet-danger" disabled={props.busy} onClick={end}>
        End lesson
      </Button>
    </Show>
  );
}
