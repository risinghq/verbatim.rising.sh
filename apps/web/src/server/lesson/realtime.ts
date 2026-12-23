import { Refused, Unavailable } from "../errors";

/** The RealtimeKit app that runs lesson rooms on the rising account. Not secrets. */
const ACCOUNT_ID = "87dbfa4b79d775c28dda68b15f58a0cb";
const APP_ID = "155873c8-db49-483e-a3e1-393c9d22cb57";
const BASE = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/realtime/kit/${APP_ID}/`;

export type Preset = "group_call_host" | "group_call_participant";

export type RecordingStatus = "INVOKED" | "RECORDING" | "UPLOADING" | "UPLOADED" | "ERRORED" | (string & {});

type RecordingFile = { download_url: string; peer_id?: string; custom_participant_id?: string | null };
type RecordingLayer = { layer_name?: string; download_urls?: Record<string, RecordingFile> };

/**
 * A recording as GET returns it. The docs give `download_url` as a list of
 * layers; the live API wraps that list as `{ links }`, so both are read.
 */
export type Recording = {
  id: string;
  status: RecordingStatus;
  session_id?: string | null;
  started_time?: string | null;
  stopped_time?: string | null;
  /** A track recording's files. A composite recording puts one URL string here. */
  download_url?: RecordingLayer[] | { links?: RecordingLayer[] } | string | null;
  /** A composite recording's audio file. */
  audio_download_url?: string | null;
};

/**
 * One call to the RealtimeKit REST API. A 5xx is RealtimeKit's trouble, so a
 * job retries it; anything else is a mistake here and fails.
 */
async function call<T>(env: Env, method: string, path: string, body?: unknown): Promise<T> {
  if (!env.RTK_API_TOKEN) throw new Refused("Lesson rooms are not set up on this server", 409);
  const response = await fetch(BASE + path, {
    method,
    headers: { authorization: `Bearer ${env.RTK_API_TOKEN}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status >= 500) throw new Unavailable(`RealtimeKit ${method} ${path}: ${response.status}`);
  const payload = (await response.json().catch(() => null)) as { success?: boolean; data?: T } | null;
  if (!response.ok || !payload?.success) {
    throw new Error(
      `RealtimeKit ${method} ${path}: ${response.status} ${JSON.stringify(payload).slice(0, 300)}`,
    );
  }
  return payload.data as T;
}

export async function createMeeting(env: Env, title: string): Promise<string> {
  return (await call<{ id: string }>(env, "POST", "meetings", { title })).id;
}

/** A join token for one person. The custom id ties their track back to our user. */
export async function addParticipant(
  env: Env,
  meetingId: string,
  person: { userId: string; name: string; preset: Preset },
): Promise<string> {
  const data = await call<{ token: string }>(env, "POST", `meetings/${meetingId}/participants`, {
    name: person.name,
    preset_name: person.preset,
    custom_participant_id: person.userId,
  });
  return data.token;
}

/** Records each participant's audio to its own file. The meeting must be live. */
export async function startTrackRecording(env: Env, meetingId: string): Promise<string> {
  const data = await call<{ recording: { id: string } }>(env, "POST", "recordings/track", {
    meeting_id: meetingId,
  });
  return data.recording.id;
}

/**
 * Records everyone mixed into one AAC file, for playback and scoring. It runs
 * beside the track recording, so the meeting allows more than one. Unlike the
 * track recording, it can start before anyone has joined.
 */
export async function startMixRecording(env: Env, meetingId: string): Promise<string> {
  const data = await call<{ id: string }>(env, "POST", "recordings", {
    meeting_id: meetingId,
    audio_config: { codec: "AAC", channel: "mono", export_file: true },
    video_config: { export_file: false },
    allow_multiple_recordings: true,
  });
  return data.id;
}

export async function stopRecording(env: Env, recordingId: string): Promise<void> {
  await call(env, "PUT", `recordings/${recordingId}`, { action: "stop" });
}

export async function getRecording(env: Env, recordingId: string): Promise<Recording> {
  return call<Recording>(env, "GET", `recordings/${recordingId}`);
}

/** One person's audio file. userId is the custom id this app set on joining. */
export type TrackFile = { name: string; url: string; peerId: string | null; userId: string | null };

/**
 * The audio files of a finished track recording. A file is named
 * `{layer}_{rtk_user_id}_{peer_id}_{stream_kind}_{media_kind}_{date_time}.webm`,
 * where date_time is when the file was written, not when its audio starts.
 */
export function audioTracks(recording: Recording): TrackFile[] {
  const links = recording.download_url;
  if (typeof links === "string") return [];
  const layers = Array.isArray(links) ? links : (links?.links ?? []);
  return layers
    .flatMap((layer) => Object.entries(layer.download_urls ?? {}))
    .filter(
      ([name]) =>
        name
          .replace(/\.[^.]+$/, "")
          .split("_")
          .at(-2) === "audio",
    )
    .map(([name, file]) => ({
      name,
      url: file.download_url,
      peerId: file.peer_id ?? null,
      userId: file.custom_participant_id ?? null,
    }));
}

type PeerEvent = { peer_id: string; event_name: string; created_at: string };

/** When a peer was in the session, in epoch milliseconds. */
export type PeerTimes = { joinedAt: number; leftAt: number | null };

/** When each peer of a session joined and left. A rejoin is a new peer with its own file. */
export async function peerTimes(env: Env, sessionId: string): Promise<Map<string, PeerTimes>> {
  const data = await call<{ participants: { peer_events?: PeerEvent[] }[] }>(
    env,
    "GET",
    `sessions/${sessionId}/participants?include_peer_events=true`,
  );
  const events = data.participants.flatMap((participant) => participant.peer_events ?? []);
  const timeOf = (name: string) =>
    new Map(
      events
        .filter((event) => event.event_name === name)
        .map((event) => [event.peer_id, Date.parse(event.created_at)]),
    );
  const left = timeOf("PEER_LEAVING");
  return new Map(
    [...timeOf("PEER_JOINING")].map(([peer, joinedAt]) => [
      peer,
      { joinedAt, leftAt: left.get(peer) ?? null },
    ]),
  );
}
