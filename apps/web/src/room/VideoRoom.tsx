import { createEffect, createMemo, Show } from "solid-js";
import { CopyRoomLink, GuestLink } from "../components/RoomLink";
import { useAccount } from "../lib/account";
import { saveLivePiece } from "../lib/api";
import { ErrorText } from "../ui/ErrorText";
import { PageHeader } from "../ui/PageHeader";
import { RecMark } from "../ui/RecMark";
import { Board } from "./Board";
import { type Call, createCall } from "./call";
import { CallPanel } from "./CallPanel";
import { createEnd, EndButton } from "./leave";
import { createRecording } from "./recording";
import { callTitle } from "./title";
import { RoomLayout } from "./RoomLayout";

/** What a person needs to join the room's call. */
export type Entry = { lessonId: string; authToken: string };

/** A lesson in this room's own video call. */
export function VideoRoom(props: { entry: Entry }) {
  const { me } = useAccount();
  const recording = createRecording();
  const call = createCall(
    createMemo((): Call => {
      const { lessonId, authToken } = props.entry;
      return {
        authToken,
        save: (piece, agoMs) => saveLivePiece(lessonId, piece, agoMs),
        onJoined: () => recording.start(lessonId),
      };
    }),
  );
  // A guest's page shows REC from the server, so it hears of the start here.
  createEffect(
    () => (recording.on() ? call.channel() : undefined),
    (channel) => channel?.announce(),
  );
  const { ending, end, follow } = createEnd(() => props.entry.lessonId, {
    before: call.flushLines,
    announce: () => call.channel()?.announce(),
  });

  return (
    <>
      <PageHeader
        title={callTitle(me().partner)}
        mark={
          <Show when={recording.on()}>
            <RecMark title="This room is being recorded" />
          </Show>
        }
        oneLine
        wide
      >
        <EndButton busy={ending.busy()} onEnd={end} />
      </PageHeader>
      <ErrorText>{ending.error() ?? call.error() ?? recording.error()}</ErrorText>
      <RoomLayout
        call={
          <CallPanel meeting={call.meeting()} joining={call.joining()}>
            <CopyRoomLink variant="quiet" />
            <GuestLink lessonId={props.entry.lessonId} />
          </CallPanel>
        }
      >
        <Board lessonId={props.entry.lessonId} channel={call.channel()} onEnded={follow} />
      </RoomLayout>
    </>
  );
}
