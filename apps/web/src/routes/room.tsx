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
  const { me, reload } = useAccount();
  const navigate = useNavigate();
  const [entry, setEntry] = createSignal<Entry | null>(null);
  const [stage, setStage] = createSignal<HTMLDivElement>();
  const [mountError, setMountError] = createSignal<string>();
  const entering = createTask();
  const ending = createTask();

  // Guards the auto-entry: the reload after a first entry flips
  // `seenRoomNotice`, and that must not enter a second time.
  let tried = false;
  const enter = (acceptsNotice: boolean) => {
    tried = true;
    void entering.run(
      () => enterRoom(acceptsNotice),
      (joined) => {
        setEntry(joined);
        if (acceptsNotice) reload();
      },
    );
  };
  // Someone who has read the notice already agreed, so the room opens at once.
  createEffect(
    () => me().seenRoomNotice,
    (seen) => {
      if (seen && !tried) enter(false);
    },
  );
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
      setMountError(undefined);
      mountMeeting(node, joined).then(
        (meeting) => {
          leave = () => meeting.leave();
          if (left) void leave();
        },
        (error: unknown) => setMountError(error instanceof Error ? error.message : "The room did not load."),
      );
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
          <span class="rec-mark" title="This room is being recorded">
            REC
          </span>
          <button type="button" class="button danger" disabled={ending.busy()} onClick={end}>
            End lesson
          </button>
        </Show>
      </PageHeader>
      <Show
        when={entry()}
        fallback={
          <Show
            when={!me().seenRoomNotice}
            fallback={
              <section class="panel stack">
                <p>{entering.busy() ? "Opening the room…" : "The room did not open."}</p>
                <ErrorText>{entering.error()}</ErrorText>
                <Show when={entering.error()}>
                  <div class="row">
                    <button type="button" class="button" onClick={() => enter(false)}>
                      Try again
                    </button>
                  </div>
                </Show>
              </section>
            }
          >
            <section class="panel stack">
              <h2>This room records you</h2>
              <p>
                Verbatim records each of you on your own track and transcribes it, so your transcript shows
                who said each line. You and your partner both keep the recording.
              </p>
              <p>
                Entering the room means you agree to be recorded. You see this once.{" "}
                <a href="/privacy">How recordings are kept</a>
              </p>
              <div class="row">
                <button type="button" class="button" disabled={entering.busy()} onClick={() => enter(true)}>
                  Enter the room
                </button>
              </div>
              <ErrorText>{entering.error()}</ErrorText>
            </section>
          </Show>
        }
      >
        <ErrorText>{ending.error() ?? mountError()}</ErrorText>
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
  const element = document.createElement("rtk-meeting") as HTMLElement & {
    meeting: unknown;
    mode: string;
    showSetupScreen: boolean;
  };
  // Entering the room was the person's choice, so the SDK's own setup screen
  // would ask twice. Without it the element joins as soon as it connects and
  // shows a join failure in its own view.
  element.showSetupScreen = false;
  element.mode = "fill";
  element.meeting = meeting;
  node.replaceChildren(element);
  return meeting;
}
