import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import Mic from "@lucide/solid/icons/mic";
import MicOff from "@lucide/solid/icons/mic-off";
import Video from "@lucide/solid/icons/video";
import VideoOff from "@lucide/solid/icons/video-off";
import { createTask } from "../lib/data";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import styles from "./CallPanel.module.css";
import type { Meeting } from "./liveLines";
import { createPeople, type Person } from "./people";

/** The call: a tile for each person, their sound, and this person's microphone and camera. */
export function CallPanel(props: {
  meeting: Meeting | undefined;
  joining: boolean;
  /** Links to send to whoever is missing. */
  children?: JSX.Element;
}) {
  return (
    <section class="stack-sm" aria-label="Call">
      <Show when={props.joining}>
        <p class="muted" role="status">
          Joining the call. If your browser asks for the microphone and camera, allow them.
        </p>
      </Show>
      <Show when={props.meeting} keyed>
        {(meeting) => <People meeting={meeting} />}
      </Show>
      <Show when={props.children}>
        <div class={["row wrap", styles.links]}>{props.children}</div>
      </Show>
    </section>
  );
}

function People(props: { meeting: Meeting }) {
  const { people, refused } = createPeople(() => props.meeting);
  const own = () => people().find((person) => person.isSelf);
  return (
    <>
      <ul class={styles.tiles}>
        <For each={people()} keyed={(person) => person.id}>
          {(person) => <Tile person={person()} />}
        </For>
      </ul>
      <Sound people={people()} />
      <div class={["row", styles.controls]}>
        <Toggle
          on={own()?.sound != null}
          label={(on) => (on ? "Mute" : "Unmute")}
          icon={(on) => (on ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />)}
          turn={(on) => (on ? props.meeting.self.enableAudio() : props.meeting.self.disableAudio())}
        />
        <Toggle
          on={own()?.cameraOn ?? false}
          label={(on) => (on ? "Stop video" : "Start video")}
          icon={(on) =>
            on ? <Video size={16} aria-hidden="true" /> : <VideoOff size={16} aria-hidden="true" />
          }
          turn={(on) => (on ? props.meeting.self.enableVideo() : props.meeting.self.disableVideo())}
        />
      </div>
      <Refused device="microphone" reason={refused().audio} />
      <Refused device="camera" reason={refused().video} />
    </>
  );
}

function Tile(props: { person: Person }) {
  const [video, setVideo] = createSignal<HTMLVideoElement>();
  const camera = createMemo(() => props.person.camera);
  createEffect(
    () => ({ element: video(), source: camera() }),
    ({ element, source }) => {
      if (!element) return;
      source.registerVideoElement(element);
      return () => source.deregisterVideoElement(element);
    },
  );
  return (
    <li class={styles.tile}>
      <Show when={!props.person.cameraOn}>
        <Avatar name={props.person.name} picture={props.person.picture} large />
      </Show>
      <video
        ref={setVideo}
        class={[styles.video, props.person.isSelf && styles.mirrored]}
        hidden={!props.person.cameraOn}
        autoplay
        muted
        playsinline
      />
      <span class={styles.name}>
        <Show when={!props.person.sound}>
          <MicOff size={12} role="img" aria-label="Muted" />
        </Show>
        {props.person.isSelf ? "You" : props.person.name}
      </span>
    </li>
  );
}

/** Everyone else's sound. A browser may hold it back until the person clicks. */
function Sound(props: { people: Person[] }) {
  let audio: HTMLAudioElement | undefined;
  const [blocked, setBlocked] = createSignal(false);
  const play = async () => {
    try {
      await audio?.play();
      setBlocked(false);
    } catch (cause) {
      // A change of tracks interrupts the play before it, which is no refusal.
      if (cause instanceof DOMException && cause.name === "NotAllowedError") setBlocked(true);
    }
  };
  const tracks = createMemo(
    () => props.people.flatMap(({ isSelf, sound }) => (isSelf || !sound ? [] : [sound])),
    { equals: (a, b) => a.length === b.length && a.every((track, index) => track === b[index]) },
  );
  createEffect(tracks, (current) => {
    if (!audio) return;
    // Chromium keeps playing a track removed from a stream, so each change gets a new stream.
    audio.srcObject = current.length > 0 ? new MediaStream(current) : null;
    if (current.length > 0) void play();
  });
  onCleanup(() => {
    if (audio) audio.srcObject = null;
  });
  return (
    <>
      <audio
        ref={(element) => {
          audio = element;
        }}
        hidden
      />
      <Show when={blocked()}>
        <div class="row wrap" role="alert">
          <span>Your browser is holding back the sound.</span>
          <Button variant="primary" onClick={() => void play()}>
            Play sound
          </Button>
        </div>
      </Show>
    </>
  );
}

function Toggle(props: {
  on: boolean;
  label: (on: boolean) => string;
  icon: (on: boolean) => JSX.Element;
  turn: (on: boolean) => Promise<void>;
}) {
  const turning = createTask();
  return (
    <Button
      class={styles.toggle}
      disabled={turning.busy()}
      onClick={() => void turning.run(() => props.turn(!props.on))}
    >
      {props.icon(props.on)}
      {props.label(props.on)}
    </Button>
  );
}

function Refused(props: { device: "microphone" | "camera"; reason: "blocked" | "missing" | null }) {
  return (
    <ErrorText>
      {props.reason === "blocked" &&
        `The browser cannot use your ${props.device}. Allow it for this site and close other apps that use it, then turn it on here.`}
      {props.reason === "missing" && `No ${props.device} was found. Connect one, then turn it on here.`}
    </ErrorText>
  );
}
