import { Show } from "solid-js";
import { guestCode } from "../data/guests";
import { useAccount } from "../lib/account";
import { createCopy } from "../lib/copy";
import { createTask } from "../lib/data";
import { Button, LinkButton } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";

const ROOM = "/room";

/** How often a waiting page looks for a lesson the partner opened. */
export const ROOM_POLL_MS = 10_000;

/**
 * The way into the room. It says so when the lesson there is already on.
 * It is `second` where the page asks for something else first, unless a lesson is on.
 */
export function RoomLink(props: { second?: boolean }) {
  const { me } = useAccount();
  return (
    <LinkButton href={ROOM} variant={props.second && !me().roomOpen ? undefined : "primary"}>
      {me().roomOpen ? "Join the lesson" : "Open the room"}
    </LinkButton>
  );
}

/** The room's address for the tutor to send. It works for their student only, who signs in on the way. */
export function CopyRoomLink(props: { variant?: "quiet" }) {
  const { me } = useAccount();
  const { copied, copy } = createCopy();
  return (
    <Show when={me().role === "tutor"}>
      <Button variant={props.variant} onClick={() => void copy(location.origin + ROOM)}>
        {copied() ? "Copied" : "Copy room link"}
      </Button>
    </Show>
  );
}

/** The address that lets anyone the tutor sends it to join this one lesson, without an account. */
export function GuestLink(props: { lessonId: string }) {
  const { me } = useAccount();
  const { copied, copy } = createCopy();
  const copying = createTask();
  const copyLink = () => {
    const link = guestCode(props.lessonId).then((code) => `${location.origin}/guest/${code}`);
    void copying.run(() => copy(link));
  };
  return (
    <Show when={me().role === "tutor"}>
      <Button variant="quiet" disabled={copying.busy()} onClick={copyLink}>
        {copied() ? "Copied" : "Copy guest link"}
      </Button>
      <ErrorText>{copying.error()}</ErrorText>
    </Show>
  );
}
