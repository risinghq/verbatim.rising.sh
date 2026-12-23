import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InkPoint } from "../src/shared/ink";
import { addStroke } from "../src/data/ink";
import { addQuestion, addSegment } from "../src/data/interview";
import { review } from "../src/data/lessons";
import { addNote, queue } from "../src/data/study";
import { connect } from "../src/server/db/client";
import type { Job } from "../src/server/queue";
import { queuePieces } from "../src/server/transcript/transcribe";
import {
  CLUSTER_BYTES,
  CLUSTER_MS,
  type Client,
  HEADER_BYTES,
  heard,
  mockWhisper,
  pair,
  runJob,
  seedLesson,
  segment,
  webm,
} from "./helpers";

/**
 * A room lesson that still holds an earlier transcript, sent for a new run:
 * the tutor's 150-cluster track from 250 ms, and the student's 2-cluster
 * track from two seconds in.
 */
async function bilingualLesson(tutor: Client, student: Client): Promise<{ lessonId: string; pieces: Job[] }> {
  const { lessonId } = await seedLesson(tutor, student, {
    status: "processing",
    recordingId: "run-1",
    lines: [
      { text: "Hola Sam", speaker: tutor, startMs: 0, endMs: 2000 },
      { text: "I fui library", speaker: student, startMs: 2000, endMs: 5000 },
    ],
  });
  const tracks = [
    { audioKey: `lessons/${lessonId}/tracks/tutor.webm`, speakerId: tutor.id, offsetMs: 250 },
    { audioKey: `lessons/${lessonId}/tracks/student.webm`, speakerId: student.id, offsetMs: 2000 },
  ];
  await env.AUDIO.put(tracks[0]!.audioKey, webm(150));
  await env.AUDIO.put(tracks[1]!.audioKey, webm(2));

  const sendBatch = vi.spyOn(env.JOBS, "sendBatch");
  await queuePieces(env, connect(env), lessonId, "run-1", tracks);
  const pieces = sendBatch.mock.calls.flatMap(([messages]) =>
    [...messages].map((message) => message.body as Job),
  );
  return { lessonId, pieces };
}

const greeting = () => heard(segment(-0.2, ["Hola,", 0.1, 0.5], ["Sam.", 0.6, 1.0]));
const answer = () =>
  heard(
    segment(
      -0.3,
      ["Yo", 0.1, 0.4],
      ["fui", 0.4, 0.7],
      ["to", 0.7, 0.9],
      ["the", 0.9, 1.0],
      ["library.", 1.0, 1.6],
    ),
  );

afterEach(() => {
  vi.restoreAllMocks();
});

describe("recording transcription", () => {
  it("transcribes each track in pieces, in both languages, under its speaker", async () => {
    const { tutor, student } = await pair();
    const { lessonId, pieces } = await bilingualLesson(tutor, student);
    // The tutor's 3 MB track is cut two megabytes in. Both pieces hold clusters 100 and 101, and
    // the seam between them is at 505 seconds.
    expect(pieces).toMatchObject([
      {
        kind: "transcribe-piece",
        speakerId: tutor.id,
        index: 0,
        count: 3,
        headerBytes: HEADER_BYTES,
        from: HEADER_BYTES,
        to: HEADER_BYTES + 102 * CLUSTER_BYTES,
        startMs: 0,
      },
      {
        speakerId: tutor.id,
        index: 1,
        from: HEADER_BYTES + 100 * CLUSTER_BYTES,
        to: HEADER_BYTES + 150 * CLUSTER_BYTES,
        startMs: 100 * CLUSTER_MS,
      },
      { speakerId: student.id, index: 2, offsetMs: 2000, startMs: 0 },
    ]);

    const run = mockWhisper();
    // Both pieces hear the question across the seam, and each garbles the word at its own edge.
    run.mockResolvedValueOnce(
      heard(
        segment(-0.2, ["Hola,", 0.1, 0.5], ["Sam.", 0.6, 1.0]),
        segment(-0.4, ["What", 504, 504.4], ["did", 504.4, 504.8], ["you", 505, 505.3], ["reap", 509.8, 510]),
      ),
    );
    // The piece ends in words Whisper made up: its own prompt, and one with a low log probability.
    run.mockResolvedValueOnce(
      heard(
        segment(
          -0.4,
          ["at", 0, 0.2],
          ["What", 4, 4.4],
          ["did", 4.4, 4.8],
          ["you", 5, 5.3],
          ["read?", 5.3, 5.8],
        ),
        segment(-0.88, ["Clase", 200, 200.4], ["de", 200.4, 200.6], ["inglés.", 200.6, 201]),
        segment(-2.25, ["Gracias", 240, 241]),
      ),
    );
    run.mockResolvedValueOnce(answer());
    const [first, ...rest] = pieces as [Job, ...Job[]];
    expect(await runJob(first)).toMatchObject({ acked: true });
    expect((await student.run(review, lessonId)).lesson.status).toBe("processing");
    for (const piece of rest) expect(await runJob(piece)).toMatchObject({ acked: true });

    const sent = run.mock.calls[0]![1] as { audio: string; language: string };
    expect(sent.language).toBe("es");
    expect(atob(sent.audio).length).toBe(HEADER_BYTES + 102 * CLUSTER_BYTES);

    const { lesson, lines } = await student.run(review, lessonId);
    expect(lesson.status).toBe("ready");
    expect(lines.map((line) => [line.text, line.speakerLabel, line.startMs, line.endMs])).toEqual([
      ["Hola, Sam.", "Tina Tutor", 350, 1250],
      ["Yo fui to the library.", "Sam Student", 2100, 3600],
      ["What did you read?", "Tina Tutor", 504_250, 506_050],
    ]);
    const leftover = await env.AUDIO.list({ prefix: `transcripts/${lessonId}/` });
    expect(leftover.objects).toEqual([]);
  });

  it("moves the notes and answer tags of the earlier transcript onto the lines that hold them", async () => {
    const { tutor, student } = await pair();
    const { lessonId, pieces } = await bilingualLesson(tutor, student);
    const [hello, library] = (await tutor.run(review, lessonId)).lines.map((line) => line.id) as [
      string,
      string,
    ];
    // "I fui library": the word "fui", and the whole greeting.
    const { id: wordNote } = await tutor.run(addNote, lessonId, {
      lineId: library,
      type: "grammar",
      note: "Past of go",
      correction: "went",
      charStart: 2,
      charEnd: 5,
    });
    const { id: lineNote } = await tutor.run(addNote, lessonId, {
      lineId: hello,
      type: "filler",
      note: "Warm",
    });
    const { id: questionId } = await tutor.run(addQuestion, {
      topic: "behavioral",
      difficulty: "easy",
      prompt: "Where did you go?",
      tags: [],
    });
    const { id: tagId } = await tutor.run(addSegment, lessonId, {
      questionId,
      startLineId: hello,
      endLineId: library,
    });
    // Ink on "fui" moves with the word; ink on "Hola Sam" goes, since the new line reads "Hola, Sam.".
    const ink = { type: "grammar" as const, points: [[0, 0, 0.5]] as InkPoint[] };
    const kept = await tutor.run(addStroke, lessonId, { ...ink, lineId: library, charStart: 2, charEnd: 5 });
    await tutor.run(addStroke, lessonId, { ...ink, lineId: hello, charStart: 0, charEnd: 8 });

    const run = mockWhisper();
    run.mockResolvedValueOnce(greeting());
    run.mockResolvedValueOnce(heard());
    run.mockResolvedValueOnce(answer());
    for (const piece of pieces) expect(await runJob(piece)).toMatchObject({ acked: true });

    const { lesson, lines, annotations, segments, ink: strokes } = await tutor.run(review, lessonId);
    expect(lesson.status).toBe("ready");
    const textOf = new Map(lines.map((line) => [line.id, line.text]));
    expect(strokes.map((stroke) => stroke.id)).toEqual([kept.id]);
    expect(textOf.get(strokes[0]!.lineId)?.slice(strokes[0]!.charStart, strokes[0]!.charEnd)).toBe("fui");
    const moved = new Map(annotations.map((note) => [note.id, note]));
    const word = moved.get(wordNote)!;
    expect(textOf.get(word.lineId)?.slice(word.charStart!, word.charEnd!)).toBe("fui");
    expect(textOf.get(moved.get(lineNote)!.lineId)).toBe("Hola, Sam.");
    expect(moved.get(lineNote)).toMatchObject({ charStart: null, charEnd: null });
    expect(segments).toEqual([
      expect.objectContaining({
        id: tagId,
        startLineId: lines[0]!.id,
        endLineId: lines[1]!.id,
        startOrder: 0,
        endOrder: 1,
      }),
    ]);
    expect((await student.run(queue))!.due.map((card) => card.annotation.id).toSorted()).toEqual(
      [wordNote, lineNote].toSorted(),
    );
  });

  it("moves a mark that is added while the lines are being replaced", async () => {
    const { tutor, student } = await pair();
    const { lessonId, pieces } = await bilingualLesson(tutor, student);
    const library = (await tutor.run(review, lessonId)).lines[1]!.id;
    const run = mockWhisper();
    run.mockResolvedValueOnce(greeting());
    run.mockResolvedValueOnce(heard());
    run.mockResolvedValueOnce(answer());
    const last = pieces.pop()!;
    for (const piece of pieces) await runJob(piece);

    // The swap has read the marks when it sends its batch, so these come too late for that read.
    const send = env.DB.batch.bind(env.DB);
    vi.spyOn(env.DB, "batch").mockImplementationOnce(async (statements) => {
      const fui = { lineId: library, type: "grammar" as const, charStart: 2, charEnd: 5 };
      await tutor.run(addNote, lessonId, { ...fui, note: "Past of go", correction: "went" });
      await tutor.run(addStroke, lessonId, { ...fui, points: [[0, 0, 0.5]] });
      return send(statements);
    });
    expect(await runJob(last)).toMatchObject({ acked: true });

    const { lesson, lines, annotations, ink } = await tutor.run(review, lessonId);
    expect(lesson.status).toBe("ready");
    expect(lines.map((line) => line.text)).toEqual(["Hola, Sam.", "Yo fui to the library."]);
    const fui = { lineId: lines[1]!.id, charStart: 3, charEnd: 6 };
    expect(annotations).toEqual([expect.objectContaining(fui)]);
    expect(ink).toEqual([expect.objectContaining(fui)]);
  });

  it("retries a busy model, then keeps the earlier transcript when it never answers", async () => {
    const { tutor, student } = await pair();
    const { lessonId, pieces } = await bilingualLesson(tutor, student);
    mockWhisper().mockRejectedValue(new Error("7009: Upstream service unavailable"));

    const retried = await runJob(pieces[0]!);
    expect(retried.acked).toBe(false);
    expect(retried.retryDelay).toBeGreaterThan(0);
    expect((await student.run(review, lessonId)).lesson.status).toBe("processing");

    expect(await runJob(pieces[0]!, 10)).toMatchObject({ acked: true });
    const { lesson, lines } = await student.run(review, lessonId);
    expect(lesson.status).toBe("ready");
    expect(lines.map((line) => line.text)).toEqual(["Hola Sam", "I fui library"]);
  });
});
