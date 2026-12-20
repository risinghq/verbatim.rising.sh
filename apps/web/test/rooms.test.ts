import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { me } from "../src/data/account";
import { addAgendaItem, planLesson, removePlan, review } from "../src/data/lessons";
import { endRoom, enterRoom, startRoomRecording } from "../src/data/rooms";
import type { Job } from "../src/server/jobs";
import { type Client, heard, pair, runJob, segment, webm } from "./helpers";

const FILES = "https://recordings.test/";
const fileOf = (peer: string) => `default_rtk-user_${peer}_peer_audio_1797539259161.0366.webm`;

/**
 * RealtimeKit's REST API and its recording storage for one meeting, in the
 * shapes the live API returns. The tutor is in the room before the recording
 * starts; the student joins studentJoinsAfterMs later.
 */
function fakeRealtimeKit(tutor: Client, student: Client, studentJoinsAfterMs: number) {
  const recordedAt = Date.parse("2026-12-17T20:25:44.280Z");
  const at = (ms: number) => new Date(recordedAt + ms).toISOString();
  const people = [
    { user: tutor, peer: "peer-1", joinedAt: at(-4000) },
    { user: student, peer: "peer-2", joinedAt: at(studentJoinsAfterMs) },
  ];
  const routes: Record<string, unknown> = {
    "POST meetings": { id: "meeting-1" },
    "POST meetings/meeting-1/participants": { token: "join-token" },
    "POST recordings/track": { recording: { id: "recording-1" } },
    "PUT recordings/recording-1": {},
    "POST recordings": { id: "mix-1", status: "INVOKED" },
    "PUT recordings/mix-1": {},
    // The mix starts a moment after the tracks, since it is asked for second.
    "GET recordings/mix-1": {
      id: "mix-1",
      status: "UPLOADED",
      started_time: at(1200),
      stopped_time: at(61200),
      download_url: FILES + "mix.mp4",
      audio_download_url: FILES + "mix.m4a",
    },
    "GET recordings/recording-1": {
      id: "recording-1",
      status: "UPLOADED",
      session_id: "session-1",
      started_time: at(0),
      download_url: {
        links: [
          {
            layer_name: "default",
            download_urls: Object.fromEntries(
              people.map(({ user, peer }) => [
                fileOf(peer),
                { download_url: FILES + fileOf(peer), peer_id: peer, custom_participant_id: user.id },
              ]),
            ),
          },
        ],
      },
    },
    "GET sessions/session-1/participants?include_peer_events=true": {
      participants: people.map(({ user, peer, joinedAt }) => ({
        custom_participant_id: user.id,
        peer_events: [{ peer_id: peer, event_name: "PEER_JOINING", created_at: joinedAt }],
      })),
    },
  };
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.startsWith(FILES)) return new Response(webm(2));
    const path = url.replace(/^.*\/realtime\/kit\/[^/]+\//, "");
    const data = routes[`${init?.method ?? "GET"} ${path}`];
    if (data === undefined) return new Response("not found", { status: 404 });
    return Response.json({ success: true, data });
  });
}

describe("lesson rooms", () => {
  it("lets a person in the first time only from the notice, and straight in after", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 0);

    expect(await tutor.refused(enterRoom)).toBe(409);
    expect((await tutor.run(me))?.seenRoomNotice).toBe(false);
    const entered = await tutor.run(enterRoom, true);
    expect((await tutor.run(me))?.seenRoomNotice).toBe(true);
    expect(await tutor.run(enterRoom)).toEqual(entered);
  });

  it("records into the pair's planned lesson, so its agenda carries over", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 0);
    const { id } = await student.run(planLesson, "Countries");
    await student.run(addAgendaItem, id, { kind: "topic", text: "Where I want to travel" });

    expect((await tutor.run(enterRoom, true)).lessonId).toBe(id);
    const { lesson, agenda } = await student.run(review, id);
    expect(lesson).toMatchObject({ title: "Countries", status: "recording" });
    expect(agenda.map((item) => item.text)).toEqual(["Where I want to travel"]);
    expect(await tutor.refused(removePlan, id)).toBe(409);
  });

  it("transcribes each person's track with that person as the speaker", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 3000);

    const entered = await tutor.run(enterRoom, true);
    expect(await student.run(enterRoom, true)).toEqual(entered);
    await tutor.run(startRoomRecording, entered.lessonId);
    await student.run(startRoomRecording, entered.lessonId);

    const send = vi.spyOn(env.JOBS, "send");
    expect(await student.run(endRoom, entered.lessonId)).toBe("processing");
    const collect = send.mock.calls.map(([body]) => body as Job).find((job) => job.kind === "collect-tracks");
    expect(collect).toEqual({
      kind: "collect-tracks",
      lessonId: entered.lessonId,
      recordingId: "recording-1",
    });

    const sendBatch = vi.spyOn(env.JOBS, "sendBatch");
    expect(await runJob(collect!)).toMatchObject({ acked: true });
    const pieces = sendBatch.mock.calls.flatMap(([messages]) => [...messages].map((m) => m.body as Job));
    expect(pieces).toMatchObject([
      { kind: "transcribe-piece", speakerId: tutor.id, offsetMs: 0 },
      { kind: "transcribe-piece", speakerId: student.id, offsetMs: 3000 },
    ]);

    // Each person talks over the other once: their own tracks keep them apart.
    const run = vi.spyOn(env.AI, "run") as unknown as ReturnType<typeof vi.fn>;
    run.mockResolvedValueOnce(
      heard(segment(-0.2, ["Hola", 0.5, 0.8], ["Sam.", 0.8, 1.2]), segment(-0.2, ["Good!", 3.4, 3.8])),
    );
    run.mockResolvedValueOnce(heard(segment(-0.2, ["I", 0.2, 0.3], ["fui", 0.3, 0.6], ["home.", 0.6, 1.0])));
    for (const piece of pieces) expect(await runJob(piece)).toMatchObject({ acked: true });

    const { lesson, lines } = await tutor.run(review, entered.lessonId);
    expect(lesson.status).toBe("ready");
    expect(lines.map((line) => [line.text, line.speakerLabel, line.startMs])).toEqual([
      ["Hola Sam.", "Tina Tutor", 500],
      ["I fui home.", "Sam Student", 3200],
      ["Good!", "Tina Tutor", 3400],
    ]);
  });

  it("plays the room's mixed recording in step with the transcript", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 0);
    const { lessonId } = await tutor.run(enterRoom, true);
    await tutor.run(startRoomRecording, lessonId);

    const send = vi.spyOn(env.JOBS, "send");
    await tutor.run(endRoom, lessonId);
    const collect = send.mock.calls.map(([body]) => body as Job).find((job) => job.kind === "collect-mix");
    expect(collect).toEqual({ kind: "collect-mix", lessonId, recordingId: "mix-1" });
    expect((await tutor.run(review, lessonId)).audio).toBeNull();

    expect(await runJob(collect!)).toMatchObject({ acked: true });
    expect((await tutor.run(review, lessonId)).audio).toEqual({
      url: `/api/lessons/${lessonId}/audio`,
      durationMs: 60_000,
      offsetMs: 1200,
    });
    const audio = await student.send(`/api/lessons/${lessonId}/audio`);
    expect(audio.status).toBe(200);
    expect(audio.headers.get("Content-Type")).toBe("audio/mp4");
  });
});
