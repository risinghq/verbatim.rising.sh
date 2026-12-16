import { describe, expect, it, vi } from "vitest";
import {
  ankiNoteGuid,
  buildZip,
  cardStage,
  crc32,
  DAY_MS,
  formatInterval,
  type CardDeck,
  type ReviewQueue,
} from "@verbatim/contract";
import { pair, recordedLesson, signUp } from "./helpers";

async function setupDeck() {
  const { tutor, student } = await pair();
  const { lessonId, lineIds } = await recordedLesson(tutor, student);
  await tutor.call(`/api/lessons/${lessonId}`, "PATCH", { title: "Countries & Travel" });

  await tutor.call(`/api/lessons/${lessonId}/annotations`, "POST", {
    lineId: lineIds[1],
    type: "pronunciation",
    note: "Stress the first syllable.\nWatch the <r> sound.",
    correction: "I went to the library.",
    charStart: 14,
    charEnd: 21,
  });
  await tutor.call(`/api/lessons/${lessonId}/annotations`, "POST", {
    lineId: lineIds[0],
    type: "grammar",
    note: "Use simple past here.",
  });

  const deck = await student.call<CardDeck>("/api/cards");
  return { tutor, student, lessonId, deck };
}

describe("deck browser and schedule management", () => {
  it("lists all cards with stage counts, supports lesson filter, and resets schedules", async () => {
    const { tutor, student, lessonId, deck } = await setupDeck();
    const outsider = await signUp("Other User");

    expect(deck.counts).toEqual({ total: 2, due: 2, newCards: 2, learning: 0, mature: 0 });
    expect(deck.cards[0]!.lesson.title).toBe("Countries & Travel");

    // Grade the first card three times so it becomes mature (21+ days).
    const cardId = deck.cards[0]!.id;
    const start = Date.now();
    await student.call(`/api/cards/${cardId}/grade`, "POST", { grade: 5 });
    vi.setSystemTime(start + DAY_MS);
    await student.call(`/api/cards/${cardId}/grade`, "POST", { grade: 5 });
    vi.setSystemTime(start + 7 * DAY_MS);
    await student.call(`/api/cards/${cardId}/grade`, "POST", { grade: 5 });
    vi.setSystemTime(start + 24 * DAY_MS);
    await student.call(`/api/cards/${cardId}/grade`, "POST", { grade: 5 });

    const afterGrading = await tutor.call<CardDeck>(`/api/cards?lessonId=${lessonId}`);
    expect(afterGrading.counts).toEqual({ total: 2, due: 1, newCards: 1, learning: 0, mature: 1 });
    expect(await outsider.status(`/api/cards?lessonId=${lessonId}`)).toBe(403);
    expect(await student.status("/api/cards?lessonId=missing")).toBe(404);

    // Resetting returns the card to today's queue as new.
    expect(await outsider.status(`/api/cards/${cardId}/reset`, "POST")).toBe(403);
    const reset = await student.call<{ interval: number; ease: number; repetitions: number; lapses: number }>(
      `/api/cards/${cardId}/reset`,
      "POST",
    );
    expect(reset).toMatchObject({ interval: 0, ease: 2.5, repetitions: 0, lapses: 0 });

    const afterReset = await student.call<CardDeck>("/api/cards");
    expect(afterReset.counts).toEqual({ total: 2, due: 2, newCards: 2, learning: 0, mature: 0 });
  });

  it("applies Anki review progress synced back from AnkiConnect", async () => {
    const { student, deck } = await setupDeck();
    const outsider = await signUp("Other User");
    const cardId = deck.cards[0]!.id;
    const futureDue = Date.now() + 30 * DAY_MS;

    const payload = {
      updates: [
        {
          cardId,
          interval: 30,
          ease: 2.65,
          repetitions: 4,
          lapses: 1,
          dueAt: futureDue,
        },
      ],
    };

    expect(await outsider.status("/api/cards/sync-anki", "POST", payload)).toBe(403);
    expect(await student.call<{ updated: number }>("/api/cards/sync-anki", "POST", payload)).toEqual({
      updated: 1,
    });

    const queue = await student.call<ReviewQueue>("/api/cards/due");
    expect(queue.due.map((card) => card.id)).not.toContain(cardId);
    const updatedDeck = await student.call<CardDeck>("/api/cards");
    expect(updatedDeck.counts).toEqual({ total: 2, due: 1, newCards: 1, learning: 0, mature: 1 });
    expect(updatedDeck.cards.find((card) => card.id === cardId)).toMatchObject({
      interval: 30,
      ease: 2.65,
      repetitions: 4,
      lapses: 1,
      dueAt: futureDue,
    });
  });
});

describe("Anki export and helpers", () => {
  it("exports an Anki-ready TSV file with headers, escaping, subdecks, and tags", async () => {
    const { student, lessonId, deck } = await setupDeck();
    const outsider = await signUp("Other User");
    expect(await outsider.status(`/api/anki/export.tsv?lessonId=${lessonId}`)).toBe(403);

    const res = await student.send(`/api/anki/export.tsv?lessonId=${lessonId}&deck=English&groupByLesson=1`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/tab-separated-values");
    expect(res.headers.get("Content-Disposition")).toContain("verbatim-anki-");

    const tsv = await res.text();
    const lines = tsv.trimEnd().split("\n");
    expect(lines.slice(0, 4)).toEqual(["#separator:tab", "#html:true", "#deck column:1", "#tags column:4"]);

    const dataRows = lines.slice(5);
    expect(dataRows).toHaveLength(2);

    const pronRow = dataRows.find((row) => row.includes("verbatim::pronunciation"))!;
    const [deckCol, frontCol, backCol, tagsCol] = pronRow.split("\t");
    expect(deckCol).toMatch(/^English::\d{4}-\d{2}-\d{2} Countries & Travel$/);
    expect(frontCol).toContain('<mark class="vbm-mark">library</mark>');
    expect(backCol).toContain("I went to the library.");
    expect(backCol).toContain("Watch the &lt;r&gt; sound.");
    expect(backCol).toContain("<br>");
    expect(tagsCol).toContain("verbatim");
    expect(tagsCol).toContain(
      `verbatim-id-${deck.cards.find((c) => c.annotation.type === "pronunciation")!.id}`,
    );
  });

  it("formats intervals, stages, deterministic GUIDs, CRC32 and ZIP archives", () => {
    expect(formatInterval(0)).toBe("new");
    expect(formatInterval(1)).toBe("1d");
    expect(formatInterval(16)).toBe("16d");
    expect(formatInterval(45)).toBe("1.5mo");
    expect(formatInterval(365)).toBe("1y");

    expect(cardStage({ repetitions: 0, interval: 0, lastReviewedAt: null })).toBe("new");
    expect(cardStage({ repetitions: 1, interval: 6, lastReviewedAt: 1 })).toBe("learning");
    expect(cardStage({ repetitions: 4, interval: 21, lastReviewedAt: 1 })).toBe("mature");

    expect(ankiNoteGuid("a-b-c")).toBe("vbm-abc");

    const encoder = new TextEncoder();
    expect(crc32(encoder.encode("123456789"))).toBe(0xcbf43926);

    const zip = buildZip([
      { name: "media", data: encoder.encode("{}") },
      { name: "0", data: new Uint8Array([1, 2, 3, 4]) },
    ]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // Local file header signature "PK\x03\x04"
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // End of central directory signature "PK\x05\x06" at the final 22 bytes
    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    // Total entries in EOCD
    expect(view.getUint16(zip.length - 12, true)).toBe(2);
  });
});
