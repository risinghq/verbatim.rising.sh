import { unzipSync } from "fflate";
import initSqlJs from "sql.js";
import sqlWasmModule from "sql.js/dist/sql-wasm-browser.wasm";
import { describe, expect, it, vi } from "vitest";
import { cardStage, DAY_MS, formatInterval } from "@verbatim/contract";
import { httpAudioFetcher, packAnkiApkg } from "../src/anki/package";
import { ankiNoteGuid } from "../src/anki/format";
import { renameLesson } from "../src/data/lessons";
import { addNote, deck as readDeck, grade, removeModelTake, resetCard } from "../src/data/study";
import { audioBytes, pair, recordedLesson, send, signUp } from "./helpers";

/** Instantiates sql.js inside workerd using the precompiled WASM module. */
function loadTestSql() {
  vi.stubGlobal("location", { href: "https://verbatim.test/" });
  return initSqlJs({
    instantiateWasm(imports, receiveInstance) {
      void WebAssembly.instantiate(sqlWasmModule, imports).then((instance) => {
        receiveInstance(instance);
      });
      return {};
    },
  });
}

async function setupDeck() {
  const { tutor, student } = await pair();
  const { lessonId, lineIds } = await recordedLesson(tutor, student);
  await tutor.run(renameLesson, lessonId, "Countries & Travel");

  const { id: pronId } = await tutor.run(addNote, lessonId, {
    lineId: lineIds[1]!,
    type: "pronunciation",
    note: "Stress the first syllable.\nWatch the <r> sound.",
    correction: "I went to the library.",
    charStart: 14,
    charEnd: 21,
  });
  await tutor.run(addNote, lessonId, {
    lineId: lineIds[0]!,
    type: "grammar",
    note: "Use simple past here.",
  });

  const deck = await student.run(readDeck);
  return { tutor, student, lessonId, pronId, deck };
}

async function deckWithModelTake() {
  const { tutor, student, pronId } = await setupDeck();
  await tutor.send(`/api/annotations/${pronId}/model?durationMs=2000`, {
    method: "PUT",
    raw: { body: audioBytes(256), type: "audio/webm;codecs=opus" },
  });
  const { cards } = await student.run(readDeck);
  return { tutor, student, pronId, cards, sql: await loadTestSql() };
}

describe("deck browser and schedule management", () => {
  it("lists all cards with stage counts, supports lesson filter, and resets schedules", async () => {
    const { tutor, student, lessonId, deck } = await setupDeck();
    const outsider = await signUp("Other User");

    expect(deck.counts).toEqual({ total: 2, due: 2, newCards: 2, learning: 0, mature: 0 });
    expect(deck.cards[0]!.lesson.title).toBe("Countries & Travel");

    // Grade the first card until it becomes mature (21+ days).
    const cardId = deck.cards[0]!.id;
    const start = Date.now();
    await student.run(grade, cardId, 5);
    vi.setSystemTime(start + DAY_MS);
    await student.run(grade, cardId, 5);
    vi.setSystemTime(start + 7 * DAY_MS);
    await student.run(grade, cardId, 5);
    vi.setSystemTime(start + 24 * DAY_MS);
    await student.run(grade, cardId, 5);

    const afterGrading = await tutor.run(readDeck, lessonId);
    expect(afterGrading.counts).toEqual({ total: 2, due: 1, newCards: 1, learning: 0, mature: 1 });
    expect(await outsider.refused(readDeck, lessonId)).toBe(403);
    expect(await student.refused(readDeck, "missing")).toBe(404);

    // Resetting returns the card to today's queue as new.
    expect(await outsider.refused(resetCard, cardId)).toBe(403);
    const reset = await student.run(resetCard, cardId);
    expect(reset).toMatchObject({ interval: 0, ease: 2.5, repetitions: 0, lapses: 0 });

    const afterReset = await student.run(readDeck);
    expect(afterReset.counts).toEqual({ total: 2, due: 2, newCards: 2, learning: 0, mature: 0 });
  });

  it("formats intervals and card stages", () => {
    expect(formatInterval(0)).toBe("new");
    expect(formatInterval(1)).toBe("1d");
    expect(formatInterval(16)).toBe("16d");
    expect(formatInterval(45)).toBe("1.5mo");
    expect(formatInterval(365)).toBe("1y");

    expect(cardStage({ repetitions: 0, interval: 0, lastReviewedAt: null })).toBe("new");
    expect(cardStage({ repetitions: 1, interval: 6, lastReviewedAt: 1 })).toBe("learning");
    expect(cardStage({ repetitions: 4, interval: 21, lastReviewedAt: 1 })).toBe("mature");
  });
});

describe("Anki .apkg builder", () => {
  it("packs notes, stable GUIDs, decks, schedules and model audio into a valid SQLite collection", async () => {
    const { tutor, student, pronId } = await setupDeck();
    const modelClip = audioBytes(256);
    const upload = await tutor.send(`/api/annotations/${pronId}/model?durationMs=2000`, {
      method: "PUT",
      raw: { body: modelClip, type: "audio/webm;codecs=opus" },
    });
    expect(upload.status).toBe(200);

    const beforeGrade = await student.run(readDeck);
    const pronCard = beforeGrade.cards.find((card) => card.annotation.type === "pronunciation")!;
    const grammarCard = beforeGrade.cards.find((card) => card.annotation.type === "grammar")!;

    // Grade one card so we verify both preserved review scheduling and unreviewed new cards.
    await student.run(grade, pronCard.id, 5);
    const deck = await student.run(readDeck);

    const sql = await loadTestSql();
    const fetchAudio = httpAudioFetcher((url) => student.send(url));

    const first = await packAnkiApkg(sql, deck.cards, {
      deckName: "English",
      groupByLesson: true,
      includeAudio: true,
      preserveSchedule: true,
      fetchAudio,
    });
    expect(first.audioCount).toBe(1);

    const files = unzipSync(first.bytes);
    expect(files["collection.anki2"]).toBeDefined();
    expect(files.media).toBeDefined();
    expect(files["0"]).toEqual(modelClip);

    const media = JSON.parse(new TextDecoder().decode(files.media)) as Record<string, string>;
    expect(media).toEqual({ "0": `verbatim-model-${pronId}.webm` });

    const db = new sql.Database(files["collection.anki2"]);
    try {
      const [colRow] = db.exec("SELECT ver, models, decks FROM col")[0]!.values;
      expect(colRow![0]).toBe(11);
      const models = JSON.parse(String(colRow![1])) as Record<string, { name: string }>;
      expect(Object.values(models).map((model) => model.name)).toContain("Verbatim");
      const decks = JSON.parse(String(colRow![2])) as Record<string, { name: string }>;
      expect(
        Object.values(decks).some((entry) =>
          /^English::\d{4}-\d{2}-\d{2} Countries & Travel$/.test(entry.name),
        ),
      ).toBe(true);

      const noteRows = db.exec("SELECT id, guid, flds, tags FROM notes")[0]!.values;
      expect(noteRows).toHaveLength(2);
      const byGuid = new Map(
        noteRows.map((row) => [
          String(row[1]),
          { id: Number(row[0]), flds: String(row[2]), tags: String(row[3]) },
        ]),
      );

      const pronNote = byGuid.get(ankiNoteGuid(pronCard.id));
      expect(pronNote).toBeDefined();
      const [pronFront, pronBack] = pronNote!.flds.split("\x1f");
      expect(pronFront).toContain('<mark class="vbm-mark">library</mark>');
      expect(pronBack).toContain("I went to the library.");
      expect(pronBack).toContain("Watch the &lt;r&gt; sound.");
      expect(pronBack).toContain(`[sound:verbatim-model-${pronId}.webm]`);
      expect(pronNote!.tags).toContain("verbatim::pronunciation");

      const grammarNote = byGuid.get(ankiNoteGuid(grammarCard.id));
      expect(grammarNote).toBeDefined();
      expect(grammarNote!.tags).toContain("verbatim::grammar");

      const cardRows = db.exec("SELECT nid, type, queue, ivl, factor, reps, lapses FROM cards")[0]!.values;
      const cardByNoteId = new Map(
        cardRows.map((row) => [
          Number(row[0]),
          {
            type: Number(row[1]),
            queue: Number(row[2]),
            ivl: Number(row[3]),
            factor: Number(row[4]),
            reps: Number(row[5]),
            lapses: Number(row[6]),
          },
        ]),
      );

      // Graded card preserves SM-2 schedule; ungraded card exports as new.
      expect(cardByNoteId.get(pronNote!.id)).toEqual({
        type: 2,
        queue: 2,
        ivl: 1,
        factor: 2600,
        reps: 1,
        lapses: 0,
      });
      expect(cardByNoteId.get(grammarNote!.id)).toEqual({
        type: 0,
        queue: 0,
        ivl: 0,
        factor: 2500,
        reps: 0,
        lapses: 0,
      });
    } finally {
      db.close();
    }

    // Re-exporting produces the exact same GUIDs so Anki updates notes instead of duplicating them.
    const second = await packAnkiApkg(sql, deck.cards, {
      deckName: "English",
      includeAudio: false,
      fetchAudio,
    });
    const reopened = new sql.Database(unzipSync(second.bytes)["collection.anki2"]);
    try {
      const guids = reopened.exec("SELECT guid FROM notes")[0]!.values.map((row) => String(row[0]));
      expect(guids.toSorted()).toEqual([ankiNoteGuid(pronCard.id), ankiNoteGuid(grammarCard.id)].toSorted());
    } finally {
      reopened.close();
    }
  });

  it("exports a due date in whole days at any hour of the day", async () => {
    const { student, pronId } = await setupDeck();
    const sql = await loadTestSql();
    const { cards } = await student.run(readDeck);
    const card = cards.find((entry) => entry.annotation.id === pronId)!;

    for (const hour of [0, 3, 4, 11, 13, 23]) {
      const now = Date.UTC(2030, 0, 10, hour, 30);
      vi.setSystemTime(now);
      const { bytes } = await packAnkiApkg(
        sql,
        [{ ...card, interval: 16, repetitions: 3, lastReviewedAt: now, dueAt: now + 16 * DAY_MS }],
        { preserveSchedule: true },
      );
      const db = new sql.Database(unzipSync(bytes)["collection.anki2"]);
      try {
        const [crt] = db.exec("SELECT crt FROM col")[0]!.values[0]!;
        const [due] = db.exec("SELECT due FROM cards")[0]!.values[0]!;
        const sinceDayStart = now - Number(crt) * 1000;
        expect(due).toBe(16);
        expect(sinceDayStart).toBeGreaterThanOrEqual(0);
        expect(sinceDayStart).toBeLessThan(DAY_MS);
      } finally {
        db.close();
      }
    }
  });

  it("exports a card without its clip when the take was removed after the deck loaded", async () => {
    const { tutor, student, pronId, cards, sql } = await deckWithModelTake();
    await tutor.run(removeModelTake, pronId);

    const { audioCount } = await packAnkiApkg(sql, cards, {
      fetchAudio: httpAudioFetcher((url) => student.send(url)),
    });
    expect(audioCount).toBe(0);
  });

  it("stops the export when a recording fails to load", async () => {
    const { cards, sql } = await deckWithModelTake();

    // Without the session cookie the Worker answers 401: an expired sign-in mid-export.
    await expect(
      packAnkiApkg(sql, cards, { fetchAudio: httpAudioFetcher((url) => send(url)) }),
    ).rejects.toThrow("nothing was exported");
  });
});
