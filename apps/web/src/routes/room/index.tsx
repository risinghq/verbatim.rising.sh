import { createSignal, refresh, Show } from "solid-js";
import { enterRoom, openLinkedCall } from "../../data/rooms";
import { NoPartner } from "../../components/NextStep";
import { RecordingNotice } from "../../components/RecordingNotice";
import { CopyRoomLink, ROOM_POLL_MS } from "../../components/RoomLink";
import { useAccount } from "../../lib/account";
import { createPoll, createRead, createTask } from "../../lib/data";
import { LinkedRoom } from "../../room/LinkedRoom";
import { roomTitle } from "../../room/title";
import { type Entry, VideoRoom } from "../../room/VideoRoom";
import { Button } from "../../ui/Button";
import { ErrorText } from "../../ui/ErrorText";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";
import { Ready } from "../../ui/Ready";

/**
 * The pair's lesson room. The board holds the page whether the call runs here, in
 * Google Meet or in Zoom.
 */
export default function RoomPage() {
  const { me } = useAccount();
  return (
    <Show
      when={me().partner}
      fallback={
        <>
          <PageHeader title={roomTitle(null)} />
          <NoPartner />
        </>
      }
    >
      <PairRoom />
    </Show>
  );
}

function PairRoom() {
  const call = createRead(() => openLinkedCall());
  const [entry, setEntry] = createSignal<Entry | null>(null);
  return (
    <Ready>
      <Show
        when={entry()}
        fallback={
          <Show when={call()} fallback={<StartScreen onEntered={setEntry} checkCall={() => refresh(call)} />}>
            {(linked) => <LinkedRoom call={linked()} />}
          </Show>
        }
      >
        {(joined) => <VideoRoom entry={joined()} />}
      </Show>
    </Ready>
  );
}

/** The way into the room, with the recording notice for someone who has not agreed yet. */
function StartScreen(props: { onEntered: (entry: Entry) => void; checkCall: () => void }) {
  const { me, reload } = useAccount();
  const entering = createTask();
  // The partner may open the room, or start a call elsewhere, while this screen waits.
  createPoll(
    () => {
      reload();
      props.checkCall();
    },
    () => (entering.busy() ? null : ROOM_POLL_MS),
  );

  const enter = () => {
    const accepts = !me().seenRoomNotice;
    void entering.run(
      () => enterRoom(accepts),
      (joined) => {
        reload();
        props.onEntered(joined);
      },
    );
  };

  return (
    <>
      <PageHeader title={roomTitle(me().partner)}>
        <CopyRoomLink />
      </PageHeader>
      <Panel as="section" class="stack">
        <Show when={me().roomOpen}>
          <p>Your lesson is open in the room.</p>
        </Show>
        <RecordingNotice action={me().roomOpen ? "Joining" : "Entering"} />
        <div class="row">
          <Button variant="primary" disabled={entering.busy()} onClick={enter}>
            {me().roomOpen ? "Join the lesson" : "Enter the room"}
          </Button>
        </div>
        <ErrorText>{entering.error()}</ErrorText>
      </Panel>
      <Show when={!me().roomOpen}>
        <p>
          <a class="line-link" href="/room/link">
            Use Google Meet or Zoom instead
          </a>
        </p>
      </Show>
    </>
  );
}
