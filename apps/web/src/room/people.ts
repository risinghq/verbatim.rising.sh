import { type Accessor, createEffect, createSignal } from "solid-js";
import type { Meeting } from "./liveLines";

/** What the SDK attaches a camera to. It follows the camera as it turns on and off. */
type Camera = {
  registerVideoElement: (element: HTMLVideoElement) => void;
  deregisterVideoElement: (element: HTMLVideoElement) => void;
};

export type Person = {
  id: string;
  name: string;
  picture: string | null;
  isSelf: boolean;
  /** Their microphone, or null while it is off. */
  sound: MediaStreamTrack | null;
  cameraOn: boolean;
  camera: Camera;
};

type Device = "audio" | "video";

/** Why the browser gives no microphone or camera, or null while it does. */
const refusal = (state: string | undefined): "blocked" | "missing" | null => {
  if (state === "NO_DEVICES_AVAILABLE") return "missing";
  return state === "DENIED" || state === "SYSTEM_DENIED" || state === "COULD_NOT_START" ? "blocked" : null;
};

type Source = Camera & {
  id: string;
  name: string;
  picture?: string;
  audioEnabled: boolean;
  audioTrack?: MediaStreamTrack;
  videoEnabled: boolean;
};

const personOf = (source: Source, isSelf: boolean): Person => ({
  id: source.id,
  name: source.name,
  picture: source.picture || null,
  isSelf,
  sound: source.audioEnabled ? (source.audioTrack ?? null) : null,
  cameraOn: source.videoEnabled,
  camera: source,
});

function snapshot(meeting: Meeting) {
  const { self, participants } = meeting;
  // While someone reconnects, their old and new entries are both in the room.
  const others = participants.joined.toArray().filter((person) => !person.replacedByPeerId);
  const permissions = self.mediaPermissions as Partial<Record<Device, string>> | undefined;
  return {
    people: [personOf(self, true), ...others.map((person) => personOf(person, false))],
    refused: { audio: refusal(permissions?.audio), video: refusal(permissions?.video) },
  };
}

/** The people in a call, this browser's own person first, as the SDK reports each change. */
export function createPeople(meeting: Accessor<Meeting>) {
  const [state, setState] = createSignal(() => snapshot(meeting()));
  createEffect(meeting, (current) => {
    const { self, participants } = current;
    const { joined } = participants;
    const update = () => setState(() => snapshot(current));
    const own = ["audioUpdate", "videoUpdate", "mediaPermissionUpdate", "roomJoined"] as const;
    const theirs = [
      "participantJoined",
      "participantLeft",
      "participantsCleared",
      "participantsUpdate",
      "audioUpdate",
      "videoUpdate",
    ] as const;
    for (const event of own) self.on(event, update);
    for (const event of theirs) joined.on(event, update);
    update();
    return () => {
      for (const event of own) self.off(event, update);
      for (const event of theirs) joined.off(event, update);
    };
  });
  return { people: () => state().people, refused: () => state().refused };
}
