import { Refused, Unavailable } from "./errors";

/** The RealtimeKit app that runs lesson rooms on the rising account. Not secrets. */
const ACCOUNT_ID = "87dbfa4b79d775c28dda68b15f58a0cb";
const APP_ID = "155873c8-db49-483e-a3e1-393c9d22cb57";
const BASE = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/realtime/kit/${APP_ID}/`;

export type Preset = "group_call_host" | "group_call_participant";

export type RecordingStatus = "INVOKED" | "RECORDING" | "UPLOADING" | "UPLOADED" | "ERRORED" | (string & {});

export type Recording = {
  id: string;
  status: RecordingStatus;
  download_url?: { layer_name?: string; download_urls?: Record<string, { download_url: string }> }[] | null;
};

export type Participant = { id: string; custom_participant_id?: string | null; user_id?: string | null };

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

export async function listParticipants(env: Env, meetingId: string): Promise<Participant[]> {
  return call<Participant[]>(env, "GET", `meetings/${meetingId}/participants?per_page=100`);
}

/** Records each participant's audio to its own file. The meeting must be live. */
export async function startTrackRecording(env: Env, meetingId: string): Promise<string> {
  const data = await call<{ recording: { id: string } }>(env, "POST", "recordings/track", {
    meeting_id: meetingId,
  });
  return data.recording.id;
}

export async function stopRecording(env: Env, recordingId: string): Promise<void> {
  await call(env, "PUT", `recordings/${recordingId}`, { action: "stop" });
}

export async function getRecording(env: Env, recordingId: string): Promise<Recording> {
  return call<Recording>(env, "GET", `recordings/${recordingId}`);
}

/** startedAt is null when the file name's date_time does not parse. */
export type TrackFile = { name: string; url: string; userId: string; startedAt: number | null };

/** date_time as epoch milliseconds or seconds, or as an ISO date. */
function fileTime(text: string | undefined): number | null {
  if (!text) return null;
  const number = Number(text);
  if (Number.isFinite(number)) return number < 1e12 ? number * 1000 : number;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The audio files of a finished track recording. A file is named
 * `{prefix}_{user_id}_{peer_id}_{stream_kind}_{media_kind}_{date_time}.webm`,
 * and the prefix may hold underscores, so the fields are read from the end.
 */
export function audioTracks(recording: Recording): TrackFile[] {
  const files = (recording.download_url ?? []).flatMap((layer) => Object.entries(layer.download_urls ?? {}));
  return files.flatMap(([name, { download_url }]) => {
    const parts = name.replace(/\.[^.]+$/, "").split("_");
    const [userId, , , mediaKind, dateTime] = parts.slice(-5);
    if (parts.length < 6 || mediaKind !== "audio" || !userId) return [];
    return [{ name, url: download_url, userId, startedAt: fileTime(dateTime) }];
  });
}
