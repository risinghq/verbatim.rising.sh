import { zipSync, type Zippable } from "fflate";
import type { SqlJsStatic } from "sql.js";
import { DAY_MS } from "../shared/scheduling";
import type { DeckCard } from "../shared/study";
import { ANKI_CARD_CSS, ankiAudioFilename, formatAnkiNote, type AnkiFormatOptions } from "./format";

const MODEL_ID = 1_704_067_200_100;
const FIELD_SEP = "\x1f";
/** Anki starts a new day at 4am local time and counts due dates in those days. */
const ANKI_ROLLOVER_MS = 4 * 3_600_000;
const encoder = new TextEncoder();

/**
 * Resolves to null when the recording no longer exists. Any other failure must
 * throw: a note packed without its clip erases the clip when Anki re-imports it.
 */
export type AudioFetcher = (url: string) => Promise<{ bytes: Uint8Array; contentType: string | null } | null>;

/** An AudioFetcher over HTTP: the Worker answers 404 for a take removed since the deck loaded. */
export function httpAudioFetcher(load: (url: string) => Promise<Response>): AudioFetcher {
  return async (url) => {
    const res = await load(url);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error("Could not load a model recording, so nothing was exported. Try again.");
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      contentType: res.headers.get("Content-Type"),
    };
  };
}

export type PackApkgOptions = AnkiFormatOptions & {
  includeAudio?: boolean;
  preserveSchedule?: boolean;
  onProgress?: (done: number, total: number) => void;
  fetchAudio?: AudioFetcher;
};

/** Deterministic positive integer id derived from a string key. */
function stableId(seed: string, base: number): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return base + ((hash >>> 0) % 1_000_000_000);
}

/** First 8 hex digits of SHA-1 of the stripped sort field, as Anki expects for duplicate checks. */
async function fieldChecksum(text: string): Promise<number> {
  const plain = text.replaceAll(/<[^>]+>/gu, "").trim();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", encoder.encode(plain)));
  return new DataView(digest.buffer).getUint32(0, false);
}

function extensionForMime(contentType: string | null): string {
  const mime = (contentType ?? "").toLowerCase();
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4") || mime.includes("m4a")) return "m4a";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  if (mime.includes("wav")) return "wav";
  return "webm";
}

function buildModelsJson(nowSec: number, defaultDeckId: number) {
  return JSON.stringify({
    [String(MODEL_ID)]: {
      id: MODEL_ID,
      name: "Verbatim",
      type: 0,
      mod: nowSec,
      usn: -1,
      sortf: 0,
      did: defaultDeckId,
      tmpls: [
        {
          name: "Card 1",
          ord: 0,
          qfmt: "{{Front}}",
          afmt: "{{FrontSide}}<hr id=answer>{{Back}}",
          bqfmt: "",
          bafmt: "",
          did: null,
          bfont: "",
          bsize: 0,
        },
      ],
      flds: [
        { name: "Front", ord: 0, sticky: false, rtl: false, font: "Arial", size: 20, media: [] },
        { name: "Back", ord: 1, sticky: false, rtl: false, font: "Arial", size: 20, media: [] },
      ],
      css: ANKI_CARD_CSS,
      latexPre: "",
      latexPost: "",
      latexsvg: false,
      req: [[0, "all", [0]]],
      tags: [],
      vers: [],
    },
  });
}

function makeDeckEntry(id: number, name: string, nowSec: number) {
  return {
    id,
    name,
    mod: nowSec,
    usn: -1,
    lrnToday: [0, 0],
    revToday: [0, 0],
    newToday: [0, 0],
    timeToday: [0, 0],
    collapsed: false,
    browserCollapsed: false,
    desc: "Exported from Verbatim",
    dyn: 0,
    conf: 1,
    extendNew: 0,
    extendRev: 0,
  };
}

function buildDeckConfJson(nowSec: number) {
  return JSON.stringify({
    "1": {
      id: 1,
      mod: nowSec,
      name: "Default",
      usn: -1,
      maxTaken: 60,
      autoplay: true,
      timer: 0,
      replayq: true,
      new: {
        bury: false,
        delays: [1, 10],
        initialFactor: 2500,
        ints: [1, 4, 0],
        order: 1,
        perDay: 20,
      },
      rev: {
        bury: false,
        ease4: 1.3,
        ivlFct: 1,
        maxIvl: 36500,
        perDay: 200,
        hardFactor: 1.2,
      },
      lapse: {
        delays: [10],
        leechAction: 1,
        leechFails: 8,
        minInt: 1,
        mult: 0,
      },
    },
  });
}

function createSchema(db: { run: (sql: string) => void }) {
  const statements = [
    "CREATE TABLE col (id INTEGER PRIMARY KEY, crt INTEGER NOT NULL, mod INTEGER NOT NULL, scm INTEGER NOT NULL, ver INTEGER NOT NULL, dty INTEGER NOT NULL, usn INTEGER NOT NULL, ls INTEGER NOT NULL, conf TEXT NOT NULL, models TEXT NOT NULL, decks TEXT NOT NULL, dconf TEXT NOT NULL, tags TEXT NOT NULL)",
    "CREATE TABLE notes (id INTEGER PRIMARY KEY, guid TEXT NOT NULL, mid INTEGER NOT NULL, mod INTEGER NOT NULL, usn INTEGER NOT NULL, tags TEXT NOT NULL, flds TEXT NOT NULL, sfld TEXT NOT NULL, csum INTEGER NOT NULL, flags INTEGER NOT NULL, data TEXT NOT NULL)",
    "CREATE TABLE cards (id INTEGER PRIMARY KEY, nid INTEGER NOT NULL, did INTEGER NOT NULL, ord INTEGER NOT NULL, mod INTEGER NOT NULL, usn INTEGER NOT NULL, type INTEGER NOT NULL, queue INTEGER NOT NULL, due INTEGER NOT NULL, ivl INTEGER NOT NULL, factor INTEGER NOT NULL, reps INTEGER NOT NULL, lapses INTEGER NOT NULL, left INTEGER NOT NULL, odue INTEGER NOT NULL, odid INTEGER NOT NULL, flags INTEGER NOT NULL, data TEXT NOT NULL)",
    "CREATE TABLE revlog (id INTEGER PRIMARY KEY, cid INTEGER NOT NULL, usn INTEGER NOT NULL, ease INTEGER NOT NULL, ivl INTEGER NOT NULL, lastIvl INTEGER NOT NULL, factor INTEGER NOT NULL, time INTEGER NOT NULL, type INTEGER NOT NULL)",
    "CREATE TABLE graves (usn INTEGER NOT NULL, oid INTEGER NOT NULL, type INTEGER NOT NULL)",
    "CREATE INDEX ix_notes_usn ON notes (usn)",
    "CREATE INDEX ix_cards_usn ON cards (usn)",
    "CREATE INDEX ix_revlog_usn ON revlog (usn)",
    "CREATE INDEX ix_cards_nid ON cards (nid)",
    "CREATE INDEX ix_cards_sched ON cards (did, queue, due)",
    "CREATE INDEX ix_revlog_cid ON revlog (cid)",
    "CREATE INDEX ix_notes_csum ON notes (csum)",
  ];
  for (const sql of statements) db.run(sql);
}

/** Builds an Anki `.apkg` archive as raw bytes containing a SQLite deck and any tutor model recordings. */
export async function packAnkiApkg(
  sql: SqlJsStatic,
  cards: DeckCard[],
  options: PackApkgOptions = {},
): Promise<{ bytes: Uint8Array; audioCount: number }> {
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const dayOffsetMs = new Date(nowMs).getTimezoneOffset() * 60_000 + ANKI_ROLLOVER_MS;
  const ankiDay = (ms: number) => Math.floor((ms - dayOffsetMs) / DAY_MS);
  const today = ankiDay(nowMs);
  const collectionDayStartSec = (today * DAY_MS + dayOffsetMs) / 1000;

  const mediaMap: Record<string, string> = {};
  const mediaFiles: Zippable = {};
  const deckIds = new Map<string, number>();
  const decksObj: Record<string, ReturnType<typeof makeDeckEntry>> = {
    "1": makeDeckEntry(1, "Default", nowSec),
  };

  const ensureDeck = (name: string): number => {
    const existing = deckIds.get(name);
    if (existing !== undefined) return existing;
    const id = stableId(name, 1_704_100_000_000);
    deckIds.set(name, id);
    decksObj[String(id)] = makeDeckEntry(id, name, nowSec);
    return id;
  };

  let defaultDeckId = 1;
  const prepared: {
    card: DeckCard;
    deckId: number;
    guid: string;
    front: string;
    back: string;
    tags: string[];
    csum: number;
  }[] = [];

  const includeAudio = (options.includeAudio ?? true) && options.fetchAudio !== undefined;
  let audioIndex = 0;

  for (let i = 0; i < cards.length; i++) {
    const card = cards[i]!;
    let audioFilename: string | null = null;
    if (includeAudio && card.annotation.model && options.fetchAudio) {
      const fetched = await options.fetchAudio(card.annotation.model.url);
      if (fetched) {
        const ext = extensionForMime(fetched.contentType);
        audioFilename = ankiAudioFilename(card.annotation.id, ext);
        const key = String(audioIndex++);
        mediaMap[key] = audioFilename;
        mediaFiles[key] = [fetched.bytes, { level: 0 }];
      }
    }

    const note = formatAnkiNote(card, { ...options, audioFilename });
    const deckId = ensureDeck(note.deck);
    if (defaultDeckId === 1) defaultDeckId = deckId;
    const csum = await fieldChecksum(note.front);
    prepared.push({
      card,
      deckId,
      guid: note.guid,
      front: note.front,
      back: note.back,
      tags: note.tags,
      csum,
    });
    options.onProgress?.(i + 1, cards.length);
  }

  const db = new sql.Database();
  try {
    createSchema(db);

    const confJson = JSON.stringify({
      activeDecks: [defaultDeckId],
      curDeck: defaultDeckId,
      newSpread: 0,
      collapseTime: 1200,
      timeLim: 0,
      estTimes: true,
      dueCounts: true,
      curModel: MODEL_ID,
      nextPos: cards.length + 1,
      sortType: "noteFld",
      sortBackwards: false,
      addToCur: true,
    });

    db.run("INSERT INTO col VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [
      1,
      collectionDayStartSec,
      nowMs,
      nowMs,
      11,
      0,
      0,
      0,
      confJson,
      buildModelsJson(nowSec, defaultDeckId),
      JSON.stringify(decksObj),
      buildDeckConfJson(nowSec),
      "{}",
    ]);

    const usedIds = new Set<number>();
    const nextUniqueId = (seed: string, base: number) => {
      let id = stableId(seed, base);
      while (usedIds.has(id)) id += 1;
      usedIds.add(id);
      return id;
    };

    const insertNote = db.prepare("INSERT INTO notes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const insertCard = db.prepare(
      "INSERT INTO cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );

    for (let i = 0; i < prepared.length; i++) {
      const item = prepared[i]!;
      const noteId = nextUniqueId(`note:${item.card.id}`, 1_705_000_000_000);
      const cardRowId = nextUniqueId(`card:${item.card.id}`, 1_706_000_000_000);
      const plainFront = item.front.replaceAll(/<[^>]+>/gu, "").trim();

      insertNote.run([
        noteId,
        item.guid,
        MODEL_ID,
        nowSec,
        -1,
        ` ${item.tags.join(" ")} `,
        `${item.front}${FIELD_SEP}${item.back}`,
        plainFront,
        item.csum,
        0,
        "",
      ]);

      const preserve = Boolean(options.preserveSchedule) && item.card.lastReviewedAt !== null;
      const type = preserve ? 2 : 0;
      const queue = preserve ? 2 : 0;
      const ivl = preserve ? Math.max(1, item.card.interval) : 0;
      const factor = preserve ? Math.round(item.card.ease * 1000) : 2500;
      const reps = preserve ? item.card.repetitions : 0;
      const lapses = preserve ? item.card.lapses : 0;
      const due = preserve ? Math.max(0, ankiDay(item.card.dueAt) - today) : i + 1;

      insertCard.run([
        cardRowId,
        noteId,
        item.deckId,
        0,
        nowSec,
        -1,
        type,
        queue,
        due,
        ivl,
        factor,
        reps,
        lapses,
        0,
        0,
        0,
        0,
        "",
      ]);
    }

    insertNote.free();
    insertCard.free();

    const archive = zipSync({
      "collection.anki2": db.export(),
      media: encoder.encode(JSON.stringify(mediaMap)),
      ...mediaFiles,
    });

    return { bytes: archive, audioCount: audioIndex };
  } finally {
    db.close();
  }
}
