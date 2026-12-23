import type { BoardChannel } from "./boardFeed";
import type { Meeting } from "./liveLines";

const BOARD_MESSAGE = "board";

/** The board's channel, plus `notify`, which tells this browser's board as well as the others'. */
type RoomChannel = BoardChannel & { notify: () => void };

/** Carries the board's news over the call that the room already has open. */
export function boardChannel(meeting: Meeting): RoomChannel {
  const here = new Set<() => void>();
  // A lost announcement costs one poll interval, so a failed send is not worth a message.
  const announce = () => void meeting.participants.broadcastMessage(BOARD_MESSAGE, {}).catch(() => undefined);
  return {
    announce,
    // A broadcast does not come back to its sender, so this browser's own changes go to `here`.
    notify: () => {
      for (const heard of here) heard();
      announce();
    },
    listen: (heard) => {
      const onMessage = ({ type }: { type: string }) => {
        if (type === BOARD_MESSAGE) heard();
      };
      here.add(heard);
      meeting.participants.on("broadcastedMessage", onMessage);
      return () => {
        here.delete(heard);
        meeting.participants.off("broadcastedMessage", onMessage);
      };
    },
  };
}
