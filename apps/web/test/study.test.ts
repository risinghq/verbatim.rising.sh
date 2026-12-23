import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { readingParts } from "../src/shared/agenda";
import type { Grade } from "../src/shared/scheduling";
import { MAX_SCORED_TEXT_LENGTH } from "../src/shared/takes";
import { addAgendaItem, planLesson, removePlan, review, trends } from "../src/data/lessons";
import { addNote, editNote, grade, queue, removeModelTake, removeNote, removeTake } from "../src/data/study";
import { audioBytes, pair, recordedLesson, runJob, seedLesson, type Client } from "./helpers";

const DAY = 86_400_000;

const dueCards = async (student: Client) => (await student.run(queue))!.due;

/** A paired lesson with a pronunciation note on "library" in the student's line. */
async function notedLesson() {
  const { tutor, student } = await pair();
  const { lessonId, lineIds } = await recordedLesson(tutor, student);
  const { id: annotationId } = await tutor.run(addNote, lessonId, {
    lineId: lineIds[1]!,
    type: "pronunciation",
    note: "  Stress the first syllable.  ",
    charStart: 14,
    charEnd: 21,
  });
  return { tutor, student, lessonId, lineIds, annotationId, cardId: (await dueCards(student))[0]!.id };
}

/** The R2 object behind a model take's URL. */
const storedModel = (url: string) =>
  env.AUDIO.get(`models/${new URL(url, "http://x").searchParams.get("take")}`);

const recordRetry = (client: Client, cardId: string, query: string, bytes = 512) =>
  client.send(`/api/cards/${cardId}/takes?${query}`, {
    method: "POST",
    raw: { body: audioBytes(bytes), type: "audio/webm;codecs=opus" },
  });

describe("notes", () => {
  it("anchors a note to a word range, and only its author changes it", async () => {
    const { tutor, student, lessonId, lineIds, annotationId } = await notedLesson();
    const note = (input: Partial<Parameters<typeof addNote>[1]>) =>
      tutor.refused(addNote, lessonId, { lineId: lineIds[1]!, type: "grammar", note: "x", ...input });

    expect(await note({ note: "x".repeat(2001) })).toBe(400);
    expect(await note({ charStart: 3 })).toBe(400);
    expect(await note({ charStart: 30, charEnd: 40 })).toBe(400);
    expect(await note({ lineId: "missing" })).toBe(404);

    expect(await student.refused(editNote, annotationId, { note: "mine now" })).toBe(403);
    expect(await student.refused(removeNote, annotationId)).toBe(403);
    await tutor.run(editNote, annotationId, { type: "filler" });

    expect((await student.run(review, lessonId)).annotations).toEqual([
      expect.objectContaining({
        id: annotationId,
        type: "filler",
        note: "Stress the first syllable.",
        charStart: 14,
        charEnd: 21,
        authorName: "Tina Tutor",
        isOwn: false,
      }),
    ]);
  });

  it("marks syllables only on pronunciation notes", async () => {
    const { tutor, student, lessonId, lineIds, annotationId } = await notedLesson();
    expect(
      await tutor.refused(addNote, lessonId, {
        lineId: lineIds[1]!,
        type: "grammar",
        note: "x",
        syllables: "a-b",
      }),
    ).toBe(400);
    expect(await tutor.refused(editNote, annotationId, { syllables: "library" })).toBe(400);

    await tutor.run(editNote, annotationId, { syllables: " li - 'brar - y " });
    expect((await student.run(review, lessonId)).annotations[0]!.syllables).toBe("li·ˈbrar·y");
    expect((await dueCards(student))[0]!.annotation.syllables).toBe("li·ˈbrar·y");

    await tutor.run(editNote, annotationId, { type: "grammar" });
    expect((await student.run(review, lessonId)).annotations[0]!.syllables).toBeNull();
  });
});

describe("review schedule", () => {
  it("schedules a card by SM-2 from the grades the student gives", async () => {
    const { student, cardId } = await notedLesson();
    const start = Date.now();
    const gradeOn = (daysLater: number, value: Grade) => {
      vi.setSystemTime(start + daysLater * DAY);
      return student.run(grade, cardId, value);
    };

    // Intervals 1, 6, then the previous interval times the ease; a failed grade starts over.
    expect(await gradeOn(0, 5)).toMatchObject({ interval: 1, repetitions: 1, lapses: 0, ease: 2.6 });
    expect(await gradeOn(1, 5)).toMatchObject({ interval: 6, repetitions: 2, ease: 2.7 });
    const third = await gradeOn(7, 4);
    expect(third).toMatchObject({ interval: 16, repetitions: 3 });
    expect(third.ease).toBeCloseTo(2.7);
    expect(third.dueAt).toBe(start + 23 * DAY);
    const lapse = await gradeOn(23, 1);
    expect(lapse).toMatchObject({ interval: 1, repetitions: 0, lapses: 1 });
    expect(lapse.ease).toBeCloseTo(2.16);

    expect(await student.run(queue)).toMatchObject({
      due: [],
      upcoming: { total: 1, withinWeek: 1, nextDueAt: start + 24 * DAY },
    });
    expect(await student.refused(grade, cardId, 6 as Grade)).toBe(400);
  });
});

describe("retry takes", () => {
  it("accepts takes on pronunciation, filler and corrected notes, within the size and length caps", async () => {
    const { tutor, student, lessonId, lineIds, cardId } = await notedLesson();
    const { id: grammarId } = await tutor.run(addNote, lessonId, {
      lineId: lineIds[1]!,
      type: "grammar",
      note: "Past tense is right here.",
      correction: "   ",
    });
    const grammarCard = (await dueCards(student)).find((card) => card.annotation.type === "grammar")!;
    expect(grammarCard.annotation.correction).toBeNull();

    expect((await recordRetry(student, grammarCard.id, "durationMs=3000")).status).toBe(400);
    await tutor.run(editNote, grammarId, { note: "  ", correction: "I went to the library." });
    expect((await recordRetry(student, grammarCard.id, "durationMs=3000")).status).toBe(201);
    const corrected = (await dueCards(student)).find((card) => card.id === grammarCard.id)!;
    expect(corrected.annotation).toMatchObject({ note: "", correction: "I went to the library." });
    expect((await recordRetry(student, cardId, "durationMs=120001")).status).toBe(400);
    expect((await recordRetry(student, cardId, "durationMs=3000", 10_000_001)).status).toBe(413);
    expect((await recordRetry(student, cardId, "durationMs=3000")).status).toBe(201);
  });

  it("scores a take, waiting out a cold start", async () => {
    const { student, cardId } = await notedLesson();
    const sent: { text: unknown; key: string | null; type: string | undefined }[] = [];
    let answer = new Response("starting", { status: 503 });
    vi.stubGlobal("fetch", async (input: RequestInfo, init?: RequestInit) => {
      const request = new Request(input, init);
      if (request.url !== "https://pronunciation.test/score")
        throw new Error(`unexpected fetch ${request.url}`);
      const form = await request.formData();
      sent.push({
        text: form.get("text"),
        key: request.headers.get("Modal-Key"),
        type: (form.get("file") as File | null)?.type,
      });
      return answer;
    });

    const res = await recordRetry(student, cardId, "durationMs=3000");
    const { id: retryId } = (await res.json()) as { id: string };
    expect(await runJob({ kind: "score-take", takeId: retryId }, 1)).toEqual({
      acked: false,
      retryDelay: 30,
    });
    const scoring = (await dueCards(student))[0]!.takes[0]!;
    expect(scoring).toMatchObject({ expectedText: "library", score: { status: "scoring" } });

    const misses = ["l", "b", "ɹ", "ɛ", "i"].map((expected, i) => ({
      word: "library",
      expected,
      heard: i === 0 ? null : "ə",
      confidence: 1 - i / 1000,
    }));
    answer = Response.json({ score: 82.4, misses });
    expect(await runJob({ kind: "score-take", takeId: retryId }, 2)).toEqual({
      acked: true,
      retryDelay: undefined,
    });
    expect(sent).toEqual([
      { text: "library", key: env.PRONUNCIATION_KEY, type: "audio/webm" },
      { text: "library", key: env.PRONUNCIATION_KEY, type: "audio/webm" },
    ]);

    const [take] = (await dueCards(student))[0]!.takes;
    expect(take).toMatchObject({ id: retryId, url: `/api/takes/${retryId}/audio`, durationMs: 3000 });
    expect(take!.score).toEqual({
      status: "complete",
      score: 82.4,
      misses: misses.slice(0, 4),
      error: null,
    });
    // A repeated delivery leaves the score alone.
    expect(await runJob({ kind: "score-take", takeId: retryId }, 3)).toEqual({
      acked: true,
      retryDelay: undefined,
    });
    expect(sent).toHaveLength(2);
  });

  it("scores a take on a corrected note against the correction, not the words said", async () => {
    const { tutor, student, lessonId, lineIds } = await notedLesson();
    await tutor.run(addNote, lessonId, {
      lineId: lineIds[1]!,
      type: "word-choice",
      note: "Say where you went more precisely.",
      correction: "  I went to the public library.  ",
      charStart: 0,
      charEnd: 21,
    });
    const card = (await dueCards(student)).find((due) => due.annotation.type === "word-choice")!;
    expect(card.annotation.correction).toBe("I went to the public library.");
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo, init?: RequestInit) => {
      sent.push((await new Request(input, init).formData()).get("text"));
      return Response.json({ score: 90, misses: [] });
    });

    const { id: retryId } = (await (await recordRetry(student, card.id, "durationMs=3000")).json()) as {
      id: string;
    };
    // The take keeps the words it was recorded for.
    await tutor.run(editNote, card.annotation.id, { correction: "I visited the library." });
    await runJob({ kind: "score-take", takeId: retryId }, 1);
    expect(sent).toEqual(["I went to the public library."]);
  });

  it("fails a take the scorer still cannot take on the last attempt", async () => {
    const { student, cardId } = await notedLesson();
    vi.stubGlobal("fetch", async () => new Response("starting", { status: 503 }));
    const { id: retryId } = (await (await recordRetry(student, cardId, "durationMs=3000")).json()) as {
      id: string;
    };
    expect(await runJob({ kind: "score-take", takeId: retryId }, 10)).toEqual({
      acked: true,
      retryDelay: undefined,
    });
    const [take] = (await dueCards(student))[0]!.takes;
    expect(take!.score).toMatchObject({ status: "failed", error: "The pronunciation scorer answered 503" });
  });

  it("tells the student why the scorer refused a take", async () => {
    const { student, cardId } = await notedLesson();
    const detail = "This take does not sound like the words to say";
    vi.stubGlobal("fetch", async () => Response.json({ detail }, { status: 422 }));
    const { id: takeId } = (await (await recordRetry(student, cardId, "durationMs=3000")).json()) as {
      id: string;
    };
    expect(await runJob({ kind: "score-take", takeId }, 1)).toEqual({ acked: true, retryDelay: undefined });
    const [take] = (await dueCards(student))[0]!.takes;
    expect(take!.score).toMatchObject({ status: "failed", error: detail });
  });

  it("deletes the take audio with its note", async () => {
    const { tutor, student, annotationId, cardId } = await notedLesson();
    const { id: retryId } = (await (await recordRetry(student, cardId, "durationMs=3000")).json()) as {
      id: string;
    };
    const audio = await tutor.send(`/api/takes/${retryId}/audio`);
    expect(new Uint8Array(await audio.arrayBuffer())).toEqual(audioBytes(512));

    await tutor.run(removeNote, annotationId);
    expect(await dueCards(student)).toEqual([]);
    expect((await tutor.send(`/api/takes/${retryId}/audio`)).status).toBe(404);
    expect(await env.AUDIO.get(`takes/${retryId}`)).toBeNull();
  });

  it("lets the note's author record a model take that both people hear on the card", async () => {
    const { tutor, student, annotationId } = await notedLesson();
    const recordModel = (client: Client, query: string, bytes = 256) =>
      client.send(`/api/annotations/${annotationId}/model?${query}`, {
        method: "PUT",
        raw: { body: audioBytes(bytes), type: "audio/webm;codecs=opus" },
      });

    expect((await recordModel(student, "durationMs=2000")).status).toBe(403);
    expect((await recordModel(tutor, "durationMs=31000")).status).toBe(400);
    expect((await recordModel(tutor, "durationMs=2000", 3_000_001)).status).toBe(413);

    const first = (await (await recordModel(tutor, "durationMs=2000")).json()) as { url: string };
    const second = (await (await recordModel(tutor, "durationMs=2500", 300)).json()) as { url: string };
    expect(second.url).not.toBe(first.url);
    const { model } = (await dueCards(student))[0]!.annotation;
    expect(model).toEqual({ url: second.url, durationMs: 2500 });
    const audio = await student.send(model!.url);
    expect(new Uint8Array(await audio.arrayBuffer())).toEqual(audioBytes(300));
    expect(await storedModel(first.url)).toBeNull();

    expect(await student.refused(removeModelTake, annotationId)).toBe(403);
    await tutor.run(removeModelTake, annotationId);
    expect((await dueCards(student))[0]!.annotation.model).toBeNull();
    expect((await student.send(model!.url)).status).toBe(404);
    expect(await storedModel(second.url)).toBeNull();
  });
});

describe("trends", () => {
  it("counts the student's words and the terms flagged across lessons", async () => {
    const { tutor, student } = await pair();
    for (const _ of [1, 2]) {
      const { lessonId, lineIds } = await recordedLesson(tutor, student);
      await tutor.run(addNote, lessonId, {
        lineId: lineIds[1]!,
        type: "pronunciation",
        note: "Three syllables.",
        charStart: 14,
        charEnd: 21,
      });
    }
    const pairTrends = (await tutor.run(trends))!;
    expect(pairTrends.lessons.map((lesson) => [lesson.studentWords, lesson.annotationCount])).toEqual([
      [6, 1],
      [6, 1],
    ]);
    expect(pairTrends.recurring).toEqual([
      expect.objectContaining({
        term: "library",
        count: 2,
        lessonCount: 2,
        anchoredCount: 2,
        types: ["pronunciation"],
      }),
    ]);
  });

  it("leaves out a term noted only once", async () => {
    const { tutor, student } = await pair();
    const { lessonId, lineIds } = await recordedLesson(tutor, student);
    const once = { lineId: lineIds[1]!, type: "pronunciation" as const, note: "Three syllables." };
    await tutor.run(addNote, lessonId, { ...once, charStart: 14, charEnd: 21 });
    expect((await tutor.run(trends))!.recurring).toEqual([]);
  });

  it("tags each line's language and counts the student's share of English words", async () => {
    const { tutor, student } = await pair();
    const { lessonId } = await seedLesson(tutor, student, {
      status: "ready",
      lines: [
        { text: "¿Cómo se dice biblioteca?", speaker: tutor, startMs: 0, endMs: 1000 },
        { text: "I went to the library yesterday.", speaker: student, startMs: 1000, endMs: 2000 },
        { text: "Creo que fue el martes.", speaker: student, startMs: 2000, endMs: 3000 },
        { text: "Library.", speaker: student, startMs: 3000, endMs: 4000 },
      ],
    });
    const { lines } = await tutor.run(review, lessonId);
    expect(lines.map((line) => line.language)).toEqual(["es", "en", "es", null]);
    const [lesson] = (await tutor.run(trends))!.lessons;
    expect(lesson!.studentEnglishShare).toBeCloseTo(6 / 11);
  });

  it("measures pace and fillers on the student's lines alone", async () => {
    const { tutor, student } = await pair();
    const { lessonId, lineIds } = await seedLesson(tutor, student, {
      status: "ready",
      lines: [
        { text: "Um, tell me about your last trip.", speaker: tutor, startMs: 0, endMs: 10_000 },
        { text: "I went to, um, the mountains.", speaker: student, startMs: 20_000, endMs: 23_000 },
        { text: "We walked.", speaker: student, startMs: 40_000, endMs: 41_000 },
      ],
    });
    for (const lineId of [lineIds[0]!, lineIds[1]!]) {
      await tutor.run(addNote, lessonId, { lineId, type: "filler", note: "um" });
    }
    const [lesson] = (await tutor.run(trends))!.lessons;
    expect(lesson!.studentWordsPerMinute).toBeCloseTo(120);
    expect(lesson!.studentFillersPer100Words).toBeCloseTo(12.5);
  });
});

const recordPractice = (client: Client, itemId: string, query: string, bytes = 512) =>
  client.send(`/api/agenda/${itemId}/takes?${query}`, {
    method: "POST",
    raw: { body: audioBytes(bytes), type: "audio/webm;codecs=opus" },
  });
const idOf = async (res: Response) => ((await res.json()) as { id: string }).id;

describe("practice takes", () => {
  it("splits a reading into paragraphs, and a long paragraph into whole sentences under the score limit", () => {
    const sentence = `${"word ".repeat(39)}end.`;
    const long = Array.from({ length: 5 }, () => sentence).join(" ");
    const parts = readingParts(`First paragraph.\n\n  ${long}  \n\n\n`);
    expect(parts[0]).toBe("First paragraph.");
    expect(parts.slice(1).join(" ")).toBe(long);
    expect(parts.length).toBeGreaterThan(2);
    for (const part of parts.slice(1)) {
      expect(part.length).toBeLessThanOrEqual(MAX_SCORED_TEXT_LENGTH);
      expect(part.endsWith("end.")).toBe(true);
    }
  });

  it("records a take on one part of a planned reading, scores it, and deletes its audio with the plan", async () => {
    const { tutor, student } = await pair();
    const { id: lessonId } = await student.run(planLesson, null);
    const { id: readingId } = await tutor.run(addAgendaItem, lessonId, {
      kind: "reading",
      text: "Peru",
      body: "Peru is in South America.\n\nLima is its capital.",
    });
    const { id: topicId } = await tutor.run(addAgendaItem, lessonId, {
      kind: "topic",
      text: "Your last trip",
    });

    const refused = [
      [readingId, "durationMs=3000", 512, 400],
      [readingId, "durationMs=3000&part=2", 512, 400],
      [topicId, "durationMs=3000&part=0", 512, 400],
      [readingId, "durationMs=180001&part=1", 512, 400],
      [readingId, "durationMs=3000&part=1", 10_000_001, 413],
    ] as const;
    for (const [itemId, query, bytes, status] of refused)
      expect([query, (await recordPractice(student, itemId, query, bytes)).status]).toEqual([query, status]);

    const sent: unknown[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo, init?: RequestInit) => {
      sent.push((await new Request(input, init).formData()).get("text"));
      return Response.json({
        score: 70,
        misses: [{ word: "capital", expected: "æ", heard: "ɑː", confidence: 0.99 }],
      });
    });
    const readingTake = await idOf(await recordPractice(student, readingId, "durationMs=3000&part=1"));
    const topicTake = await idOf(await recordPractice(student, topicId, "durationMs=60000"));
    const agenda = async () => (await tutor.run(review, lessonId)).agenda;
    expect((await agenda())[0]!.takes).toEqual([
      expect.objectContaining({
        id: readingTake,
        url: `/api/takes/${readingTake}/audio`,
        expectedText: "Lima is its capital.",
        recordedBy: student.id,
        score: expect.objectContaining({ status: "scoring" }),
      }),
    ]);

    expect(await runJob({ kind: "score-take", takeId: readingTake })).toEqual({
      acked: true,
      retryDelay: undefined,
    });
    expect(sent).toEqual(["Lima is its capital."]);
    const [reading, topic] = await agenda();
    expect(reading!.takes[0]!.score).toEqual({
      status: "complete",
      score: 0.7,
      transcript: "lima is its capital",
      words: [{ word: "capital", expected: "kæpɪtəl", heard: "kapital", confidence: 0.8 }],
      error: null,
    });
    expect(topic!.takes).toEqual([
      expect.objectContaining({ id: topicTake, expectedText: null, durationMs: 60000, score: null }),
    ]);

    expect((await tutor.send(`/api/takes/${topicTake}/audio`)).status).toBe(200);
    expect(await tutor.refused(removeTake, topicTake)).toBe(403);
    await student.run(removeTake, topicTake);
    expect(await env.AUDIO.get(`takes/${topicTake}`)).toBeNull();
    expect(await env.AUDIO.get(`takes/${readingTake}`)).not.toBeNull();

    await tutor.run(removePlan, lessonId);
    expect(await env.AUDIO.get(`takes/${readingTake}`)).toBeNull();
  });
});
