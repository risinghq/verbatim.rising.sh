import { Show } from "solid-js";
import { useAccount } from "../lib/account";

/**
 * What a lesson records, for someone who has not agreed to it yet. It is shown
 * once, before their first lesson, so it covers every way of holding one.
 */
export function RecordingNotice(props: { action: string }) {
  const { me } = useAccount();
  return (
    <Show when={!me().seenRoomNotice}>
      <h2>Lessons are recorded</h2>
      <p>
        Verbatim transcribes each lesson, so you can see who said each line. In the room it also records the
        lesson, and you and your partner both keep the recording. From Google Meet and Zoom it keeps only the
        words.
      </p>
      <p>
        {props.action} means you agree. You see this once. <a href="/privacy">How recordings are kept</a>
      </p>
    </Show>
  );
}
