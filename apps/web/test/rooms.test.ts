import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { me } from "../src/data/account";
import { addAgendaItem, planLesson, removePlan, review } from "../src/data/lessons";
import { guestCode, guestInvite, guestRoom, joinAsGuest } from "../src/data/guests";
import { addStroke } from "../src/data/ink";
import { addQuestion, addSegment, removeQuestion, saveRubric } from "../src/data/interview";
import { addNote, grade, queue } from "../src/data/study";
import {
  addBankQuestion,
  addCard,
  endRoom,
  endTurn,
  enterRoom,
  sessionBoard,
  startRoomRecording,
  startTurn,
} from "../src/data/rooms";
import type { Job } from "../src/server/queue";
import {
  CLUSTER_MS,
  callWith,
  type Client,
  heard,
  mockWhisper,
  ok,
  pair,
  refusal,
  runJob,
  segment,
  send as request,
  webm,
} from "./helpers";

const FILES = "https://recordings.test/";
const fileOf = (peer: string) => `default_rtk-user_${peer}_peer_audio_1797539259161.0366.webm`;

/** The recording starts this long after the lesson, which every test starts at 15:00:00. */
const RECORDED_MS = 9000;

/**
 * RealtimeKit's REST API and its recording storage for one meeting, in the
 * shapes the live API returns. The tutor is in the room before the recording
 * starts; the student joins studentJoinsAfterMs later, and guests after 5
 * seconds. The recording stops stopsAfterMs in. The tutor's track covers all of
 * it unless tutorPlaysMs is shorter; every other track plays for 5 seconds.
 */
function fakeRealtimeKit(
  tutor: Client,
  student: Client,
  studentJoinsAfterMs: number,
  {
    guests = [],
    stopsAfterMs = 8000,
    tutorPlaysMs = stopsAfterMs,
  }: { guests?: { id: string }[]; stopsAfterMs?: number; tutorPlaysMs?: number } = {},
) {
  const recordedAt = Date.parse("2026-12-01T15:00:00Z") + RECORDED_MS;
  const at = (ms: number) => new Date(recordedAt + ms).toISOString();
  const people: { user: { id: string }; peer: string; joinedAt: string }[] = [
    { user: tutor, peer: "peer-1", joinedAt: at(-4000) },
    { user: student, peer: "peer-2", joinedAt: at(studentJoinsAfterMs) },
    ...guests.map((user, i) => ({ user, peer: `peer-${i + 3}`, joinedAt: at(5000) })),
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
      stopped_time: at(stopsAfterMs),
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
    if (url === FILES + fileOf("peer-1")) {
      return new Response(webm(Math.ceil(tutorPlaysMs / CLUSTER_MS) + 1));
    }
    if (url.startsWith(FILES)) return new Response(webm(2));
    const path = url.replace(/^.*\/realtime\/kit\/[^/]+\//, "");
    const data = routes[`${init?.method ?? "GET"} ${path}`];
    if (data === undefined) return new Response("not found", { status: 404 });
    return Response.json({ success: true, data });
  });
}

/** Ends the room and collects its tracks. Returns the jobs that transcribe them. */
async function endAndCollect(tutor: Client, lessonId: string): Promise<Job[]> {
  const send = vi.spyOn(env.JOBS, "send");
  await tutor.run(endRoom, lessonId);
  const collect = send.mock.calls.map(([body]) => body as Job).find((job) => job.kind === "collect-tracks");
  const sendBatch = vi.spyOn(env.JOBS, "sendBatch");
  expect(await runJob(collect!)).toMatchObject({ acked: true });
  return sendBatch.mock.calls.flatMap(([messages]) => [...messages].map((m) => m.body as Job));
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

  it("tells both people while the room is open, and nobody else", async () => {
    const { tutor, student } = await pair();
    const { tutor: stranger } = await pair();
    fakeRealtimeKit(tutor, student, 0);
    const open = async () =>
      Promise.all([tutor, student, stranger].map(async (person) => (await person.run(me))?.roomOpen));

    await tutor.run(planLesson, "Countries");
    expect(await open()).toEqual([false, false, false]);
    const { lessonId } = await tutor.run(enterRoom, true);
    expect(await open()).toEqual([true, true, false]);
    await tutor.run(endRoom, lessonId);
    expect(await open()).toEqual([false, false, false]);
  });

  it("takes a bank question on a planned lesson, and carries it into the room", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 0);
    const { id: questionId } = await tutor.run(addQuestion, {
      topic: "behavioral",
      difficulty: "easy",
      prompt: "Tell me about your job",
      tags: [],
    });
    const { id } = await tutor.run(planLesson, null);

    expect(await student.refused(addBankQuestion, id, questionId)).toBe(403);
    await tutor.run(addBankQuestion, id, questionId);
    expect((await tutor.run(review, id)).agenda).toMatchObject([
      { text: "Tell me about your job", questionId },
    ]);
    expect((await tutor.run(enterRoom, true)).lessonId).toBe(id);
    expect((await tutor.run(sessionBoard, id)).agenda).toMatchObject([{ questionId }]);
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
    expect(await student.refused(endRoom, entered.lessonId)).toBe(403);
    expect(await tutor.run(endRoom, entered.lessonId)).toBe("processing");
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
      { kind: "transcribe-piece", speakerId: tutor.id, offsetMs: 9000 },
      { kind: "transcribe-piece", speakerId: student.id, offsetMs: 12_000 },
    ]);

    // Each person talks over the other once: their own tracks keep them apart.
    const run = mockWhisper();
    run.mockResolvedValueOnce(
      heard(segment(-0.2, ["Hola", 0.5, 0.8], ["Sam.", 0.8, 1.2]), segment(-0.2, ["Good!", 3.4, 3.8])),
    );
    run.mockResolvedValueOnce(heard(segment(-0.2, ["I", 0.2, 0.3], ["fui", 0.3, 0.6], ["home.", 0.6, 1.0])));
    for (const piece of pieces) expect(await runJob(piece)).toMatchObject({ acked: true });

    const { lesson, lines } = await tutor.run(review, entered.lessonId);
    expect(lesson.status).toBe("ready");
    expect(lines.map((line) => [line.text, line.speakerLabel, line.startMs])).toEqual([
      ["Hola Sam.", "Tina Tutor", 9500],
      ["I fui home.", "Sam Student", 12_200],
      ["Good!", "Tina Tutor", 12_400],
    ]);
  });

  it("times a late joiner's track from its end, since it begins some time after they join", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 3000, { stopsAfterMs: 12_000 });
    const { lessonId } = await tutor.run(enterRoom, true);
    await tutor.run(startRoomRecording, lessonId);

    const pieces = await endAndCollect(tutor, lessonId);
    // Five seconds of track that ended 12 seconds in began 7 seconds in.
    expect(pieces).toMatchObject([
      { speakerId: tutor.id, offsetMs: 9000 },
      { speakerId: student.id, offsetMs: 16_000 },
    ]);
  });

  it("times a track that begins late from its end, even for someone already in the room", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 3000, { stopsAfterMs: 12_000, tutorPlaysMs: 10_000 });
    const { lessonId } = await tutor.run(enterRoom, true);
    await tutor.run(startRoomRecording, lessonId);

    const pieces = await endAndCollect(tutor, lessonId);
    expect(pieces).toMatchObject([
      { speakerId: tutor.id, offsetMs: 11_000 },
      { speakerId: student.id, offsetMs: 16_000 },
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
      offsetMs: 10_200,
    });
    const audio = await student.send(`/api/lessons/${lessonId}/audio`);
    expect(audio.status).toBe(200);
    expect(audio.headers.get("Content-Type")).toBe("audio/mp4");
  });
});

/** A pair in an open room, and a way for the student to add a question. */
async function openRoom() {
  const { tutor, student } = await pair();
  fakeRealtimeKit(tutor, student, 0);
  const { lessonId } = await tutor.run(enterRoom, true);
  await student.run(enterRoom, true);
  const ask = async (text: string) =>
    (await student.run(addAgendaItem, lessonId, { kind: "topic", text })).id;
  return { tutor, student, lessonId, ask };
}

describe("the session board", () => {
  it("keeps one question open: starting another closes the one before", async () => {
    const { tutor, student, lessonId, ask } = await openRoom();
    const first = await ask("Tell me about yourself");
    const second = await ask("Why this company?");

    await tutor.run(startTurn, lessonId, first);
    await student.run(startTurn, lessonId, second);
    await tutor.run(startTurn, lessonId, first);

    const { turns } = await student.run(sessionBoard, lessonId);
    expect(turns.map((turn) => [turn.agendaItemId, turn.startedBy, turn.endedAt === null])).toEqual([
      [first, tutor.id, false],
      [second, student.id, false],
      [first, tutor.id, true],
    ]);
    await student.run(endTurn, lessonId);
    const after = await tutor.run(sessionBoard, lessonId);
    expect(after.turns.every((turn) => turn.endedAt !== null)).toBe(true);
  });

  it("refuses a question from another lesson, and turns outside an open room", async () => {
    const { tutor, lessonId } = await openRoom();
    const other = await tutor.run(planLesson, "Elsewhere");
    const { id: stray } = await tutor.run(addAgendaItem, other.id, { kind: "topic", text: "Not here" });
    expect(await tutor.refused(startTurn, lessonId, stray)).toBe(404);

    const planned = await tutor.run(addAgendaItem, other.id, { kind: "topic", text: "Later" });
    expect(await tutor.refused(startTurn, other.id, planned.id)).toBe(409);
  });

  it("closes the open question when the room ends", async () => {
    const { tutor, lessonId, ask } = await openRoom();
    await tutor.run(startRoomRecording, lessonId);
    await tutor.run(startTurn, lessonId, await ask("Walk me through a project"));

    await tutor.run(endRoom, lessonId);
    const { turns, ended } = await tutor.run(sessionBoard, lessonId);
    expect(ended).toBe(true);
    expect(turns).toHaveLength(1);
    expect(turns[0]!.endedAt).not.toBeNull();
    expect((await tutor.run(review, lessonId)).turns).toEqual(
      turns.map((turn) => ({ ...turn, lineIds: [] })),
    );
  });

  it("shows the tutor's bank to the tutor only, and adds a bank question once", async () => {
    const { tutor, student, lessonId } = await openRoom();
    const { id: questionId } = await tutor.run(addQuestion, {
      topic: "behavioral",
      difficulty: "easy",
      prompt: "Describe a conflict at work",
    });

    expect((await student.run(sessionBoard, lessonId)).bank).toEqual([]);
    expect((await tutor.run(sessionBoard, lessonId)).bank.map((q) => q.id)).toContain(questionId);
    expect(await student.refused(addBankQuestion, lessonId, questionId)).toBe(403);

    const added = await tutor.run(addBankQuestion, lessonId, questionId);
    expect(await tutor.run(addBankQuestion, lessonId, questionId)).toEqual(added);
    const { agenda } = await student.run(sessionBoard, lessonId);
    expect(agenda.map((item) => [item.text, item.questionId])).toEqual([
      ["Describe a conflict at work", questionId],
    ]);

    await tutor.run(removeQuestion, questionId);
    const kept = await student.run(sessionBoard, lessonId);
    expect(kept.agenda.map((item) => [item.text, item.questionId])).toEqual([
      ["Describe a conflict at work", null],
    ]);
  });
});

/**
 * One person's browser sends a piece of their microphone that began agoMs
 * before now, and Whisper hears these words in it, timed in seconds from the
 * piece's start.
 */
function say(speaker: Client, lessonId: string, agoMs: number, ...words: [string, number, number][]) {
  mockWhisper().mockResolvedValueOnce(heard(segment(-0.2, ...words)));
  return sendPiece(speaker, lessonId, agoMs);
}

const sendPiece = (speaker: Client, lessonId: string, agoMs: number) =>
  speaker.send(`/api/lessons/${lessonId}/live?agoMs=${agoMs}`, {
    method: "POST",
    raw: { body: webm(1), type: "audio/webm" },
  });

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

describe("live lines", () => {
  it("saves what each person says with them as the speaker, timed from the room's start", async () => {
    const { tutor, student, lessonId } = await openRoom();
    later(10_000);
    expect(await ok(say(student, lessonId, 2000, ["Hello", 0, 0.4], ["there.", 0.4, 0.8]))).toEqual({
      lines: 1,
    });
    later(1000);
    await ok(say(tutor, lessonId, 500, ["Hi!", 0.1, 0.3]));

    const { lines } = await tutor.run(sessionBoard, lessonId);
    expect(lines.map((line) => [line.text, line.speakerId, line.speakerLabel, line.startMs])).toEqual([
      ["Hello there.", student.id, "Sam Student", 8000],
      ["Hi!", tutor.id, "Tina Tutor", 10_600],
    ]);
  });

  it("refuses a piece outside an open room, and says when Whisper is down", async () => {
    const { tutor, lessonId } = await openRoom();
    const planned = await tutor.run(planLesson, "Later");
    expect((await sendPiece(tutor, planned.id, 0)).status).toBe(409);

    mockWhisper().mockRejectedValueOnce(new Error("7009: Upstream service unavailable"));
    expect((await sendPiece(tutor, lessonId, 0)).status).toBe(503);
  });

  it("shows the last few lines, then the open question's answer, then the last answer", async () => {
    const { tutor, student, lessonId, ask } = await openRoom();
    for (const word of ["one", "two", "three", "four", "five", "six", "seven"]) {
      later(1000);
      await ok(say(student, lessonId, 0, [word, 0, 0.2]));
    }
    const said = async () => (await tutor.run(sessionBoard, lessonId)).lines.map((line) => line.text);
    expect(await said()).toEqual(["two", "three", "four", "five", "six", "seven"]);

    later(10_000);
    await tutor.run(startTurn, lessonId, await ask("Tell me about a team you led"));
    later(10_000);
    await ok(say(student, lessonId, 5000, ["I", 0, 0.2], ["led", 0.2, 0.5], ["five.", 0.5, 0.9]));
    expect(await said()).toEqual(["I led five."]);

    later(10_000);
    await tutor.run(endTurn, lessonId);
    later(10_000);
    await ok(say(student, lessonId, 1000, ["Thanks.", 0, 0.4]));
    expect(await said()).toEqual(["I led five."]);

    const { turns, lines } = await tutor.run(review, lessonId);
    const inTurn = lines.filter((line) => turns[0]!.lineIds.includes(line.id));
    expect(inTurn.map((line) => line.text)).toEqual(["I led five."]);
  });

  it("gives way to the recording's transcript when the room ends", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 0);
    const { lessonId } = await tutor.run(enterRoom, true);
    await tutor.run(startRoomRecording, lessonId);
    later(10_000);
    await ok(say(tutor, lessonId, 0, ["Hola", 0.5, 0.8], ["Sam.", 0.8, 1.2]));

    const pieces = await endAndCollect(tutor, lessonId);
    const run = mockWhisper();
    run.mockResolvedValueOnce(heard(segment(-0.2, ["Hola", 0.5, 0.8], ["Sam.", 0.8, 1.2])));
    run.mockResolvedValueOnce(heard());
    for (const piece of pieces) await runJob(piece);

    const { lesson, lines } = await tutor.run(review, lessonId);
    expect(lesson.status).toBe("ready");
    expect(lines.map((line) => [line.id.startsWith("live-"), line.text])).toEqual([[false, "Hola Sam."]]);
  });

  it("keeps what a late joiner said before their track began, with its note", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 3000, { stopsAfterMs: 12_000 });
    const { lessonId } = await tutor.run(enterRoom, true);
    await tutor.run(startRoomRecording, lessonId);
    later(14_000);
    await ok(say(student, lessonId, 1000, ["Sorry", 0, 0.4], ["late.", 0.4, 0.8]));
    const said = (await tutor.run(sessionBoard, lessonId)).lines[0]!;
    await tutor.run(addNote, lessonId, {
      lineId: said.id,
      type: "grammar",
      charStart: 6,
      charEnd: 10,
      note: "Say you are late",
    });

    const pieces = await endAndCollect(tutor, lessonId);
    const run = mockWhisper();
    // The tutor talks through all of the student's line.
    run.mockResolvedValueOnce(heard(segment(-0.2, ["Hello", 0.5, 2.5], ["Sam.", 2.5, 6])));
    run.mockResolvedValueOnce(heard(segment(-0.2, ["Ready.", 0.5, 1])));
    for (const piece of pieces) await runJob(piece);

    const { lesson, lines, annotations } = await tutor.run(review, lessonId);
    expect(lesson.status).toBe("ready");
    expect(lines.map((line) => [line.text, line.speakerLabel, line.startMs])).toEqual([
      ["Hello Sam.", "Tina Tutor", 9500],
      ["Sorry late.", "Sam Student", 13_000],
      ["Ready.", "Sam Student", 16_500],
    ]);
    expect(annotations).toMatchObject([{ lineId: lines[1]!.id, charStart: 6, charEnd: 10 }]);
  });

  it("takes a line once when the track holds its words but is timed just after it", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 3000, { stopsAfterMs: 12_000 });
    const { lessonId } = await tutor.run(enterRoom, true);
    await tutor.run(startRoomRecording, lessonId);
    later(15_000);
    await ok(say(student, lessonId, 0, ["Good", 0, 0.4], ["morning", 0.4, 0.8], ["Tina.", 0.8, 1.2]));

    const pieces = await endAndCollect(tutor, lessonId);
    const run = mockWhisper();
    run.mockResolvedValueOnce(heard());
    run.mockResolvedValueOnce(
      heard(segment(-0.2, ["Good", 0, 0.4], ["morning,", 0.4, 0.8], ["Tina.", 0.8, 1.6])),
    );
    for (const piece of pieces) await runJob(piece);

    const { lines } = await tutor.run(review, lessonId);
    expect(lines.map((line) => [line.text, line.startMs])).toEqual([["Good morning, Tina.", 16_000]]);
  });

  it("keeps the first words of a line whose rest is in the track", async () => {
    const { tutor, student } = await pair();
    fakeRealtimeKit(tutor, student, 3000, { stopsAfterMs: 12_000 });
    const { lessonId } = await tutor.run(enterRoom, true);
    await tutor.run(startRoomRecording, lessonId);
    later(15_000);
    await ok(
      say(
        student,
        lessonId,
        0,
        ["Good", 0, 0.5],
        ["morning,", 0.5, 1],
        ["I", 1, 1.4],
        ["am", 1.4, 1.8],
        ["ready.", 1.8, 2.6],
      ),
    );

    const pieces = await endAndCollect(tutor, lessonId);
    const run = mockWhisper();
    run.mockResolvedValueOnce(heard());
    run.mockResolvedValueOnce(heard(segment(-0.2, ["I", 0, 0.4], ["am", 0.4, 0.8], ["ready.", 0.8, 1.6])));
    for (const piece of pieces) await runJob(piece);

    const { lines } = await tutor.run(review, lessonId);
    expect(lines.map((line) => [line.text, line.startMs])).toEqual([
      ["Good morning,", 15_000],
      ["I am ready.", 16_000],
    ]);
  });
});

/** An open room whose agenda holds one bank question, and that agenda item. */
async function bankRoom() {
  const room = await openRoom();
  const { id: questionId } = await room.tutor.run(addQuestion, {
    topic: "behavioral",
    difficulty: "easy",
    prompt: "Tell me about a hard deadline",
  });
  await room.tutor.run(addBankQuestion, room.lessonId, questionId);
  const { agenda } = await room.tutor.run(sessionBoard, room.lessonId);
  return { ...room, questionId, itemId: agenda[0]!.id };
}

describe("drilling a review card", () => {
  it("offers due cards to the tutor, hides the answer until the turn ends, and takes a grade", async () => {
    const { tutor, student, lessonId } = await openRoom();
    later(5000);
    await ok(say(student, lessonId, 1000, ["I", 0, 0.2], ["go", 0.2, 0.4], ["yesterday.", 0.4, 0.9]));
    const lineId = (await tutor.run(sessionBoard, lessonId)).lines[0]!.id;
    const noted = { lineId, type: "grammar" as const, charStart: 2, charEnd: 4 };
    await tutor.run(addNote, lessonId, { ...noted, note: "Past of go", correction: "went" });

    const { due } = await tutor.run(sessionBoard, lessonId);
    expect(due.map((choice) => choice.text)).toEqual(["I go yesterday."]);
    expect((await student.run(sessionBoard, lessonId)).due).toEqual([]);
    const cardId = due[0]!.id;
    expect(await student.refused(addCard, lessonId, cardId)).toBe(403);
    const { id: itemId } = await tutor.run(addCard, lessonId, cardId);
    expect((await tutor.run(addCard, lessonId, cardId)).id).toBe(itemId);
    expect((await tutor.run(sessionBoard, lessonId)).due).toEqual([]);

    await student.run(startTurn, lessonId, itemId);
    const answer = { note: "Past of go", correction: "went" };
    const asked = await student.run(sessionBoard, lessonId);
    expect(asked.card).toMatchObject({ id: cardId, said: "I go yesterday.", charStart: 2, answer: null });
    expect((await tutor.run(sessionBoard, lessonId)).card?.answer).toMatchObject(answer);

    later(5000);
    await ok(say(student, lessonId, 1000, ["I", 0, 0.2], ["went", 0.2, 0.4], ["yesterday.", 0.4, 0.9]));
    await student.run(endTurn, lessonId);
    const retried = await student.run(sessionBoard, lessonId);
    expect(retried.lines.map((line) => line.text)).toEqual(["I went yesterday."]);
    expect(retried.card).toMatchObject({ answer, graded: false });

    await tutor.run(grade, cardId, 4);
    expect((await tutor.run(sessionBoard, lessonId)).card?.graded).toBe(true);
    expect((await student.run(queue))!.due).toEqual([]);
  });
});

describe("reviewing an answer", () => {
  it("tags a closed bank question as its answer, with the notes and ink on its lines", async () => {
    const { tutor, student, lessonId, ask, questionId, itemId } = await bankRoom();
    later(1000);
    await ok(say(student, lessonId, 0, ["Too", 0, 0.2], ["late.", 0.2, 0.5]));
    later(5000);
    await tutor.run(startTurn, lessonId, itemId);
    later(5000);
    await ok(say(student, lessonId, 2000, ["We", 0, 0.2], ["shipped.", 0.2, 0.6]));
    later(5000);
    await student.run(endTurn, lessonId);

    const board = await tutor.run(sessionBoard, lessonId);
    const line = board.lines[0]!;
    expect(board.lines.map((l) => l.text)).toEqual(["We shipped."]);
    expect(board.answer).toMatchObject({
      questionId,
      startLineId: line.id,
      endLineId: line.id,
      rubric: null,
    });

    await tutor.run(addNote, lessonId, { lineId: line.id, type: "word-choice", note: "Say delivered." });
    const ink = { type: "grammar" as const, points: [[0, 0, 0.5]] as [number, number, number][] };
    await student.run(addStroke, lessonId, { ...ink, lineId: line.id, charStart: 3, charEnd: 11 });
    await tutor.run(saveRubric, board.answer!.id, { structure: { rating: "strong" } });
    const reviewed = await student.run(sessionBoard, lessonId);
    expect(reviewed.annotations.map((a) => [a.lineId, a.note])).toEqual([[line.id, "Say delivered."]]);
    expect(reviewed.ink.map((stroke) => stroke.lineId)).toEqual([line.id]);
    expect(reviewed.answer?.rubric?.structure?.rating).toBe("strong");

    // The next question shows only its own lines, so the last answer's marks leave the board.
    await student.run(startTurn, lessonId, await ask("What do you do on weekends?"));
    later(5000);
    await ok(say(student, lessonId, 1000, ["I", 0, 0.2], ["hike.", 0.2, 0.5]));
    await student.run(endTurn, lessonId);
    const next = await tutor.run(sessionBoard, lessonId);
    expect(next.lines.map((l) => l.text)).toEqual(["I hike."]);
    expect([next.annotations, next.ink, next.answer]).toEqual([[], [], null]);
  });

  it("keeps an answer that starts just before its turn, in that turn only", async () => {
    const { student, lessonId, ask, itemId } = await bankRoom();
    await student.run(startTurn, lessonId, itemId);
    later(5000);
    await student.run(startTurn, lessonId, await ask("What do you do on weekends?"));
    later(500);
    await ok(say(student, lessonId, 1000, ["Hiking.", 0, 2]));
    const second = await student.run(sessionBoard, lessonId);
    expect(second.lines.map((line) => line.text)).toEqual(["Hiking."]);

    later(5000);
    await student.run(startTurn, lessonId, itemId);
    const again = await student.run(sessionBoard, lessonId);
    expect(again.earlier.flatMap((take) => take.lines)).toEqual([]);
  });

  it("keeps earlier takes and their notes beside a new one, newest first", async () => {
    const { tutor, student, lessonId, ask, itemId } = await bankRoom();
    const take = async (word: string) => {
      later(5000);
      await student.run(startTurn, lessonId, itemId);
      later(5000);
      await ok(say(student, lessonId, 1000, [word, 0, 0.3]));
      return tutor.run(sessionBoard, lessonId);
    };
    const first = await take("First.");
    expect(first.earlier).toEqual([]);
    const lineId = first.lines[0]!.id;
    await tutor.run(addNote, lessonId, { lineId, type: "word-choice", note: "Say more." });
    const ink = { type: "grammar" as const, points: [[0, 0, 0.5]] as [number, number, number][] };
    await student.run(addStroke, lessonId, { ...ink, lineId, charStart: 0, charEnd: 6 });
    await take("Second.");

    // A question in between belongs to neither take.
    later(5000);
    await student.run(startTurn, lessonId, await ask("What do you do on weekends?"));
    later(5000);
    await ok(say(student, lessonId, 1000, ["Hike.", 0, 0.3]));
    expect((await tutor.run(sessionBoard, lessonId)).earlier).toEqual([]);

    const board = await take("Third.");
    expect(board.lines.map((line) => line.text)).toEqual(["Third."]);
    expect(board.earlier.map((t) => [t.number, t.lines.map((line) => line.text)])).toEqual([
      [2, ["Second."]],
      [1, ["First."]],
    ]);
    expect(board.annotations.map((note) => note.lineId)).toEqual([lineId]);
    expect([board.ink, board.answer]).toEqual([[], null]);
  });

  it("tags the open answer when the room ends", async () => {
    const { tutor, student, lessonId, questionId, itemId } = await bankRoom();
    await tutor.run(startRoomRecording, lessonId);
    await tutor.run(startTurn, lessonId, itemId);
    later(5000);
    await ok(say(student, lessonId, 1000, ["On", 0, 0.2], ["time.", 0.2, 0.5]));

    await tutor.run(endRoom, lessonId);
    const { segments } = await tutor.run(review, lessonId);
    expect(segments.map((s) => s.questionId)).toEqual([questionId]);
  });

  it("keeps a segment the tutor tagged by hand over the same lines", async () => {
    const { tutor, student, lessonId, itemId } = await bankRoom();
    await tutor.run(startTurn, lessonId, itemId);
    later(5000);
    await ok(say(student, lessonId, 1000, ["Late", 0, 0.2], ["again.", 0.2, 0.5]));
    const line = (await tutor.run(sessionBoard, lessonId)).lines[0]!;
    const { id: other } = await tutor.run(addQuestion, {
      topic: "behavioral",
      difficulty: "easy",
      prompt: "Tell me about a failure",
    });
    const { id: byHand } = await tutor.run(addSegment, lessonId, {
      questionId: other,
      startLineId: line.id,
      endLineId: line.id,
    });

    await tutor.run(endTurn, lessonId);
    expect((await tutor.run(review, lessonId)).segments.map((s) => s.id)).toEqual([byHand]);
  });
});

/** Calls a server function as somebody with no session. */
const anyone = <Args extends unknown[], Result>(fn: (...args: Args) => Promise<Result>, ...args: Args) =>
  callWith({}, fn, ...args);

const sendGuestPiece = (pass: string) =>
  request("/api/guest/live?agoMs=1000", {
    method: "POST",
    raw: { body: webm(1), type: "audio/webm" },
    headers: { "X-Guest-Pass": pass },
  });

describe("guests by link", () => {
  it("gives the tutor one link, which works only while the room is open", async () => {
    const { tutor, student, lessonId } = await openRoom();
    expect(await student.refused(guestCode, lessonId)).toBe(403);
    const code = await tutor.run(guestCode, lessonId);
    expect(await tutor.run(guestCode, lessonId)).toBe(code);
    expect(await anyone(guestInvite, code)).toEqual({ tutorName: "Tina Tutor", open: true });
    expect(await refusal(anyone(guestInvite, "made-up"))).toBe(404);

    const { pass } = await anyone(joinAsGuest, code, "Gala Guest", null);
    await tutor.run(endRoom, lessonId);
    expect(await anyone(guestInvite, code)).toMatchObject({ open: false });
    expect(await refusal(anyone(joinAsGuest, code, "Gala Guest", pass))).toBe(409);
    expect(await anyone(guestRoom, pass)).toEqual({ open: false, recording: false, question: null });
    expect((await sendGuestPiece(pass)).status).toBe(409);
    const planned = await tutor.run(planLesson, "Later");
    expect(await tutor.refused(guestCode, planned.id)).toBe(409);
  });

  it("keeps a returning guest one speaker, and stops at eight guests", async () => {
    const { tutor, lessonId } = await openRoom();
    const code = await tutor.run(guestCode, lessonId);
    const { pass } = await anyone(joinAsGuest, code, "Gala Guest", null);
    for (let i = 2; i <= 8; i += 1) await anyone(joinAsGuest, code, `Guest ${i}`, null);

    expect(await refusal(anyone(joinAsGuest, code, "One too many", null))).toBe(409);
    expect((await anyone(joinAsGuest, code, "Gala Guest", pass)).pass).toBe(pass);
    const forged = `${pass.split(".")[0]}.forged`;
    expect(await refusal(anyone(guestRoom, forged))).toBe(401);
    expect((await sendGuestPiece(forged)).status).toBe(401);
  });

  it("names a guest on live lines and in the transcript of their track", async () => {
    const { tutor, student, lessonId } = await openRoom();
    await tutor.run(startRoomRecording, lessonId);
    const { pass } = await anyone(joinAsGuest, await tutor.run(guestCode, lessonId), "Gala Guest", null);
    later(10_000);
    mockWhisper().mockResolvedValueOnce(heard(segment(-0.2, ["Hello.", 0, 0.4])));
    await ok(sendGuestPiece(pass));
    const live = (await student.run(sessionBoard, lessonId)).lines;
    expect(live.map((line) => [line.text, line.speakerLabel])).toEqual([["Hello.", "Gala Guest"]]);

    fakeRealtimeKit(tutor, student, 0, { guests: [{ id: live[0]!.speakerId! }] });
    const pieces = await endAndCollect(tutor, lessonId);
    const run = mockWhisper();
    for (const word of ["Tutor.", "Student.", "Guest."]) {
      run.mockResolvedValueOnce(heard(segment(-0.2, [word, 0.5, 1])));
    }
    for (const piece of pieces) expect(await runJob(piece)).toMatchObject({ acked: true });

    const { lesson, lines } = await tutor.run(review, lessonId);
    expect(lesson.status).toBe("ready");
    expect(lines.map((line) => [line.text, line.speakerLabel, line.startMs])).toEqual([
      ["Hello.", "Gala Guest", 9000],
      ["Tutor.", "Tina Tutor", 9500],
      ["Student.", "Sam Student", 12_500],
      ["Guest.", "Gala Guest", 14_500],
    ]);
  });

  it("shows a guest the open question, but never a line from the student's review cards", async () => {
    const { tutor, student, lessonId, ask } = await openRoom();
    const { pass } = await anyone(joinAsGuest, await tutor.run(guestCode, lessonId), "Gala Guest", null);
    expect(await anyone(guestRoom, pass)).toEqual({ open: true, recording: false, question: null });
    await tutor.run(startTurn, lessonId, await ask("Why this company?"));
    expect(await anyone(guestRoom, pass)).toEqual({
      open: true,
      recording: false,
      question: "Why this company?",
    });

    await tutor.run(startRoomRecording, lessonId);
    expect(await anyone(guestRoom, pass)).toMatchObject({ recording: true });

    later(5000);
    await ok(say(student, lessonId, 1000, ["I", 0, 0.2], ["go", 0.2, 0.4], ["yesterday.", 0.4, 0.9]));
    const lineId = (await tutor.run(sessionBoard, lessonId)).lines[0]!.id;
    await tutor.run(addNote, lessonId, {
      lineId,
      type: "grammar",
      charStart: 2,
      charEnd: 4,
      note: "Past of go",
      correction: "went",
    });
    const { due } = await tutor.run(sessionBoard, lessonId);
    const { id: drill } = await tutor.run(addCard, lessonId, due[0]!.id);
    await tutor.run(startTurn, lessonId, drill);
    expect(await anyone(guestRoom, pass)).toEqual({ open: true, recording: true, question: null });
  });
});
