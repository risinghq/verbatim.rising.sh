import { Show } from "solid-js";
import { useAccount } from "../lib/account";
import { createCopy } from "../lib/copy";

const ROOM = "/room";

/** How often a waiting page looks for a lesson the partner opened. */
export const ROOM_POLL_MS = 10_000;

/** The way into the room. It says so when the lesson there is already on. */
export function RoomLink() {
  const { me } = useAccount();
  return (
    <a href={ROOM} class="button primary">
      {me().roomOpen ? "Join the lesson" : "Open the lesson room"}
    </a>
  );
}

/** The room's address for the tutor to send. It works for their student only, who signs in on the way. */
export function CopyRoomLink() {
  const { me } = useAccount();
  const { copied, copy } = createCopy();
  return (
    <Show when={me().role === "tutor"}>
      <button type="button" class="button" onClick={() => void copy(location.origin + ROOM)}>
        {copied() ? "Copied" : "Copy room link"}
      </button>
    </Show>
  );
}
