import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addQuestion, addSegment } from "../src/data/interview";
import { review } from "../src/data/lessons";
import { addNote, queue } from "../src/data/study";
import type { Job } from "../src/server/jobs";
import { audioKeyOf, type Client, ok, pair, runJob } from "./helpers";

const HEADER_BYTES = 146;
const CLUSTER_BYTES = 20_000;
const CLUSTER_MS = 5000;

/**
 * A recording shaped like Chrome's WebM: a header, then clusters of unknown
 * size every five seconds, each opening with a four-byte Timecode.
 */
function webm(clusters: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(HEADER_BYTES + clusters * CLUSTER_BYTES);
  bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
  for (let i = 0; i < clusters; i++) {
    const time = i * CLUSTER_MS;
    bytes.set(
      [0x1f, 0x43, 0xb6, 0x75, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xe7, 0x84].concat([
        time >>> 24,
        (time >>> 16) & 0xff,
        (time >>> 8) & 0xff,
        time & 0xff,
      ]),
      HEADER_BYTES + i * CLUSTER_BYTES,
    );
  }
  return bytes;
}

type Segment = { avg_logprob: number; words: { word: string; start: number; end: number }[] };

/** Whisper's answer for one piece, in seconds from the piece's start. */
const heard = (...segments: Segment[]) => ({ text: "", segments });
const segment = (avg_logprob: number, ...words: [string, number, number][]): Segment => ({
  avg_logprob,
  words: words.map(([word, start, end]) => ({ word, start, end })),
});

/** A finished lesson with the captions Meet gave, and a 150-cluster recording sent for transcription. */
async function bilingualLesson(tutor: Client): Promise<{ lessonId: string; pieces: Job[] }> {
  const { id: lessonId } = await ok<{ id: string }>(tutor.extension("/api/lessons", { method: "POST" }));
  await ok(
    tutor.extension(`/api/lessons/${lessonId}/lines`, {
      method: "POST",
      json: {
        lines: [
          { order: 0, text: "Hola Sam", startMs: 0, endMs: 2000, speakerLabel: "Tina Tutor" },
          { order: 1, text: "I fui library", startMs: 2000, endMs: 5000, speakerLabel: "Sam Student" },
        ],
      },
    }),
  );
  await ok(tutor.extension(`/api/lessons/${lessonId}/finish`, { method: "POST" }));
  const uploaded = await ok(
    tutor.extension(`/api/lessons/${lessonId}/audio?durationMs=750000&offsetMs=250`, {
      method: "PUT",
      raw: { body: webm(150), type: "audio/webm" },
    }),
  );
  expect(uploaded).toEqual({ status: "processing" });

  const sendBatch = vi.spyOn(env.JOBS, "sendBatch");
  expect(await runJob({ kind: "transcribe", lessonId, audioKey: await audioKeyOf(lessonId) })).toMatchObject({
    acked: true,
  });
  const pieces = sendBatch.mock.calls.flatMap(([messages]) =>
    [...messages].map((message) => message.body as Job),
  );
  return { lessonId, pieces };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("recording transcription", () => {
  it("replaces the captions with Whisper's words in both languages, keeping the speakers", async () => {
    const { tutor, student } = await pair();
    const { lessonId, pieces } = await bilingualLesson(tutor);
    // 3 MB cut at the cluster two megabytes in: cluster 100, at 500 seconds.
    expect(pieces).toMatchObject([
      {
        kind: "transcribe-piece",
        index: 0,
        count: 2,
        headerBytes: HEADER_BYTES,
        from: HEADER_BYTES,
        startMs: 0,
      },
      {
        index: 1,
        count: 2,
        from: HEADER_BYTES + 100 * CLUSTER_BYTES,
        to: HEADER_BYTES + 150 * CLUSTER_BYTES,
      },
    ]);
    expect(pieces[1]).toMatchObject({ startMs: 100 * CLUSTER_MS });

    const run = vi.spyOn(env.AI, "run") as unknown as ReturnType<typeof vi.fn>;
    run.mockResolvedValueOnce(
      heard(
        segment(-0.2, ["Hola,", 0.1, 0.5], ["Sam.", 0.6, 1.0]),
        segment(
          -0.3,
          ["Yo", 2.1, 2.4],
          ["fui", 2.4, 2.7],
          ["to", 2.7, 2.9],
          ["the", 2.9, 3.0],
          ["library.", 3.0, 3.6],
        ),
      ),
    );
    // The piece ends in words Whisper made up, with a low log probability.
    run.mockResolvedValueOnce(
      heard(
        segment(-0.4, ["What", 1.0, 1.3], ["did", 1.3, 1.5], ["you", 1.5, 1.7], ["read?", 1.7, 2.2]),
        segment(-2.25, ["Gracias", 290, 291]),
      ),
    );
    const [first, second] = pieces as [Job, Job];
    expect(await runJob(first)).toMatchObject({ acked: true });
    expect((await student.run(review, lessonId)).lesson.status).toBe("processing");
    expect(await runJob(second)).toMatchObject({ acked: true });

    const sent = run.mock.calls[0]![1] as { audio: string; language: string };
    expect(sent.language).toBe("es");
    expect(atob(sent.audio).length).toBe(HEADER_BYTES + 100 * CLUSTER_BYTES);

    const { lesson, lines } = await student.run(review, lessonId);
    expect(lesson.status).toBe("ready");
    expect(lines.map((line) => [line.text, line.speakerLabel, line.startMs, line.endMs])).toEqual([
      ["Hola, Sam.", "Tina Tutor", 350, 1250],
      ["Yo fui to the library.", "Sam Student", 2350, 3850],
      ["What did you read?", "Sam Student", 501_250, 502_450],
    ]);
    const leftover = await env.AUDIO.list({ prefix: `transcripts/${lessonId}/` });
    expect(leftover.objects).toEqual([]);
  });

  it("keeps the notes and answer tags written on the captions, on the transcript lines that hold them", async () => {
    const { tutor, student } = await pair();
    const { lessonId, pieces } = await bilingualLesson(tutor);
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

    const run = vi.spyOn(env.AI, "run") as unknown as ReturnType<typeof vi.fn>;
    run.mockResolvedValueOnce(
      heard(
        segment(-0.2, ["Hola,", 0.1, 0.5], ["Sam.", 0.6, 1.0]),
        segment(
          -0.3,
          ["Yo", 2.1, 2.4],
          ["fui", 2.4, 2.7],
          ["to", 2.7, 2.9],
          ["the", 2.9, 3.0],
          ["library.", 3.0, 3.6],
        ),
      ),
    );
    run.mockResolvedValueOnce(heard());
    for (const piece of pieces) expect(await runJob(piece)).toMatchObject({ acked: true });

    const { lesson, lines, annotations, segments } = await tutor.run(review, lessonId);
    expect(lesson.status).toBe("ready");
    const textOf = new Map(lines.map((line) => [line.id, line.text]));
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

  it("retries a busy model, then keeps the captions when it never answers", async () => {
    const { tutor, student } = await pair();
    const { lessonId, pieces } = await bilingualLesson(tutor);
    vi.spyOn(env.AI, "run").mockRejectedValue(new Error("7009: Upstream service unavailable"));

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
