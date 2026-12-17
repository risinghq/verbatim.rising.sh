import { useNavigate } from "@solidjs/router";
import { createEffect, createSignal, Show } from "solid-js";
import { endRoom, enterRoom, startRoomRecording } from "../data/rooms";
import { useAccount } from "../lib/account";
import { createTask } from "../lib/data";
import { ErrorText, PageHeader } from "../ui";

type Entry = { lessonId: string; authToken: string };

/**
 * The pair's lesson room. Entering it starts the lesson, and the room records
 * each person's audio on its own, so the transcript knows who said what.
 */
export default function RoomPage() {
  const { me } = useAccount();
  const navigate = useNavigate();
  const [entry, setEntry] = createSignal<Entry | null>(null);
  const [stage, setStage] = createSignal<HTMLDivElement>();
  const entering = createTask();
  const ending = createTask();

  const enter = () => void entering.run(() => enterRoom(), setEntry);
  const end = () => {
    const lesson = entry()?.lessonId;
    if (lesson)
      void ending.run(
        () => endRoom(lesson),
        () => navigate(`/lessons/${lesson}`),
      );
  };

  // The SDK touches the camera and the DOM, so it loads only in the browser,
  // once there is a token and a node to mount the meeting in.
  createEffect(
    () => ({ node: stage(), joined: entry() }),
    ({ node, joined }) => {
      if (!node || !joined) return;
      let left = false;
      let leave: (() => Promise<unknown>) | undefined;
      void mountMeeting(node, joined).then((meeting) => {
        leave = () => meeting.leave();
        if (left) void leave();
      });
      return () => {
        left = true;
        void leave?.();
      };
    },
  );

  return (
    <>
      <PageHeader title={me().partner ? `Lesson with ${me().partner?.name}` : "Lesson room"}>
        <Show when={entry()}>
          <button type="button" class="button danger" disabled={ending.busy()} onClick={end}>
            End lesson
          </button>
        </Show>
      </PageHeader>
      <Show
        when={entry()}
        fallback={
          <section class="panel stack">
            <p>
              The room records each of you on your own track, so your transcript shows who said each line. It
              starts when the first of you enters.
            </p>
            <div class="row">
              <button type="button" class="button" disabled={entering.busy()} onClick={enter}>
                Enter the room
              </button>
            </div>
            <ErrorText>{entering.error()}</ErrorText>
          </section>
        }
      >
        <ErrorText>{ending.error()}</ErrorText>
        <div class="room-stage" ref={setStage} />
      </Show>
    </>
  );
}

async function mountMeeting(node: HTMLElement, entry: Entry) {
  const [{ default: RealtimeKitClient }, { defineCustomElements }] = await Promise.all([
    import("@cloudflare/realtimekit"),
    import("@cloudflare/realtimekit-ui/loader"),
  ]);
  await defineCustomElements();
  const meeting = await RealtimeKitClient.init({
    authToken: entry.authToken,
    defaults: { audio: true, video: true },
  });
  meeting.self.on("roomJoined", () => void startRoomRecording(entry.lessonId));
  const element = document.createElement("rtk-meeting") as HTMLElement & { meeting: unknown; mode: string };
  element.mode = "fill";
  element.meeting = meeting;
  node.replaceChildren(element);
  return meeting;
}
