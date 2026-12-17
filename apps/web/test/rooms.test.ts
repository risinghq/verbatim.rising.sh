import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { review } from "../src/data/lessons";
import { endRoom, enterRoom, startRoomRecording } from "../src/data/rooms";
import type { Job } from "../src/server/jobs";
import { type Client, heard, pair, runJob, segment, webm } from "./helpers";

const FILES = "https://recordings.test/";

/**
 * RealtimeKit's REST API and its recording storage for one meeting. The tutor's
 * file names them by RealtimeKit's participant id and the student's by the
 * custom id this app set, so both ways of naming a track are covered.
 */
function fakeRealtimeKit(tutor: Client, student: Client, studentJoinsAfterMs: number) {
  const startedAt = Date.now();
  const files = {
    [`rec_rtk-tutor_peer-1_webcam_audio_${startedAt}.webm`]: webm(2),
    [`rec_${student.id}_peer-2_webcam_audio_${(startedAt + studentJoinsAfterMs) / 1000}.webm`]: webm(2),
  };
  const routes: Record<string, unknown> = {
    "POST meetings": { id: "meeting-1" },
    "POST meetings/meeting-1/participants": { token: "join-token" },
    "POST recordings/track": { recording: { id: "recording-1" } },
    "PUT recordings/recording-1": {},
    "GET recordings/recording-1": {
      id: "recording-1",
      status: "UPLOADED",
      download_url: [
        {
          download_urls: Object.fromEntries(
            Object.keys(files).map((name) => [name, { download_url: FILES + name }]),
          ),
        },
      ],
    },
    "GET meetings/meeting-1/participants?per_page=100": [
      { id: "rtk-tutor", custom_participant_id: tutor.id },
      { id: "rtk-student", custom_participant_id: student.id },
    ],
  };
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.startsWith(FILES)) return new Response(files[url.slice(FILES.length)]);
    const path = url.replace(/^.*\/realtime\/kit\/[^/]+\//, "");
    const data = routes[`${init?.method ?? "GET"} ${path}`];
    if (data === undefined) return new Response("not found", { status: 404 });
    return Response.json({ success: true, data });
  });
}

describe("lesson rooms", () => {
  it("transcribes each person's track with that person as the speaker", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 3000);

    const entered = await tutor.run(enterRoom);
    expect(await student.run(enterRoom)).toEqual(entered);
    await tutor.run(startRoomRecording, entered.lessonId);
    await student.run(startRoomRecording, entered.lessonId);

    const send = vi.spyOn(env.JOBS, "send");
    expect(await student.run(endRoom, entered.lessonId)).toBe("processing");
    const [collect] = send.mock.calls.map(([body]) => body as Job);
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
});
