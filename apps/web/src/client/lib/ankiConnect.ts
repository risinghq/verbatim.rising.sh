import {
  ANKI_CARD_CSS,
  ankiAudioFilename,
  ankiIdTag,
  DAY_MS,
  formatAnkiNote,
  MIN_EASE,
  type AnkiFormatOptions,
  type AnkiScheduleUpdate,
  type DeckCard,
} from "@verbatim/contract";

export const DEFAULT_ANKI_CONNECT_URL = "http://127.0.0.1:8765";
const MODEL_NAME = "Verbatim";

type AnkiConnectReply<T> = { result: T; error: string | null };

async function invoke<T>(url: string, action: string, params?: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, version: 6, ...(params ? { params } : {}) }),
    });
  } catch {
    throw new Error(
      `Could not reach AnkiConnect at ${url}. Make sure Anki is open with AnkiConnect (2055492159) installed and ${location.origin} added to webCorsOriginList.`,
    );
  }
  if (!response.ok) throw new Error(`AnkiConnect returned HTTP ${response.status}`);
  const payload = (await response.json()) as AnkiConnectReply<T>;
  if (payload.error) throw new Error(`AnkiConnect: ${payload.error}`);
  return payload.result;
}

export async function testAnkiConnect(url: string): Promise<number> {
  return invoke<number>(url, "version");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function extensionForMime(contentType: string | null): string {
  const mime = (contentType ?? "").toLowerCase();
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4") || mime.includes("m4a")) return "m4a";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  if (mime.includes("wav")) return "wav";
  return "webm";
}

async function ensureModel(url: string): Promise<string> {
  const models = await invoke<string[]>(url, "modelNames");
  if (models.includes(MODEL_NAME)) return MODEL_NAME;
  await invoke(url, "createModel", {
    modelName: MODEL_NAME,
    inOrderFields: ["Front", "Back"],
    css: ANKI_CARD_CSS,
    cardTemplates: [
      {
        Name: "Card 1",
        Front: "{{Front}}",
        Back: "{{FrontSide}}<hr id=answer>{{Back}}",
      },
    ],
  });
  return MODEL_NAME;
}

export type AnkiPushResult = {
  added: number;
  updated: number;
  unchanged: number;
  audioUploaded: number;
};

type NoteInfo = {
  noteId: number;
  tags: string[];
  fields: Record<string, { value: string }>;
};

/** Idempotently pushes Verbatim flashcards (and model audio) to local Anki Desktop via AnkiConnect. */
export async function pushDeckToAnki(
  cards: DeckCard[],
  options: AnkiFormatOptions & {
    url: string;
    includeAudio?: boolean;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<AnkiPushResult> {
  const { url } = options;
  const includeAudio = options.includeAudio ?? true;
  const modelName = await ensureModel(url);

  const existingIds = await invoke<number[]>(url, "findNotes", { query: "tag:verbatim" });
  const existingByIdTag = new Map<string, NoteInfo>();
  if (existingIds.length > 0) {
    const infos = await invoke<NoteInfo[]>(url, "notesInfo", { notes: existingIds });
    for (const info of infos) {
      const idTag = info.tags.find((tag) => tag.startsWith("verbatim-id-"));
      if (idTag) existingByIdTag.set(idTag, info);
    }
  }

  const createdDecks = new Set<string>();
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  let audioUploaded = 0;

  for (let i = 0; i < cards.length; i++) {
    const card = cards[i]!;
    let audioFilename: string | null = null;

    if (includeAudio && card.annotation.model) {
      try {
        const res = await fetch(card.annotation.model.url, { credentials: "same-origin" });
        if (res.ok) {
          const bytes = new Uint8Array(await res.arrayBuffer());
          const ext = extensionForMime(res.headers.get("Content-Type"));
          audioFilename = ankiAudioFilename(card.annotation.id, ext);
          await invoke(url, "storeMediaFile", {
            filename: audioFilename,
            data: bytesToBase64(bytes),
          });
          audioUploaded += 1;
        }
      } catch {
        // Keep going if a single audio fetch fails.
      }
    }

    const note = formatAnkiNote(card, { ...options, audioFilename });
    if (!createdDecks.has(note.deck)) {
      await invoke(url, "createDeck", { deck: note.deck });
      createdDecks.add(note.deck);
    }

    const existing = existingByIdTag.get(note.idTag);
    if (existing) {
      const prevFront = existing.fields.Front?.value ?? "";
      const prevBack = existing.fields.Back?.value ?? "";
      if (prevFront !== note.front || prevBack !== note.back) {
        await invoke(url, "updateNoteFields", {
          note: {
            id: existing.noteId,
            fields: { Front: note.front, Back: note.back },
          },
        });
        updated += 1;
      } else {
        unchanged += 1;
      }
    } else {
      await invoke(url, "addNote", {
        note: {
          deckName: note.deck,
          modelName,
          fields: { Front: note.front, Back: note.back },
          options: { allowDuplicate: false },
          tags: note.tags,
        },
      });
      added += 1;
    }

    options.onProgress?.(i + 1, cards.length);
  }

  return { added, updated, unchanged, audioUploaded };
}

type CardInfo = {
  cardId: number;
  note: number;
  type: number;
  interval: number;
  factor: number;
  reps: number;
  lapses: number;
  mod: number;
};

/** Reads SM-2 scheduling progress for synced Verbatim cards from Anki Desktop. */
export async function pullProgressFromAnki(cards: DeckCard[], url: string): Promise<AnkiScheduleUpdate[]> {
  const byTag = new Map(cards.map((card) => [ankiIdTag(card.id), card]));
  const cardIds = await invoke<number[]>(url, "findCards", { query: "tag:verbatim" });
  if (cardIds.length === 0) return [];

  const cardInfos = await invoke<CardInfo[]>(url, "cardsInfo", { cards: cardIds });
  const noteIds = [...new Set(cardInfos.map((info) => info.note))];
  const noteInfos = await invoke<NoteInfo[]>(url, "notesInfo", { notes: noteIds });
  const tagByNote = new Map<number, string>();
  for (const note of noteInfos) {
    const idTag = note.tags.find((tag) => tag.startsWith("verbatim-id-"));
    if (idTag) tagByNote.set(note.noteId, idTag);
  }

  const now = Date.now();
  const updates: AnkiScheduleUpdate[] = [];
  for (const info of cardInfos) {
    const idTag = tagByNote.get(info.note);
    if (!idTag) continue;
    const local = byTag.get(idTag);
    if (!local) continue;
    if (info.reps === 0 && info.lapses === 0) continue;

    const interval = info.interval > 0 ? info.interval : 1;
    const ease = info.factor > 0 ? Math.max(MIN_EASE, Math.min(5, info.factor / 1000)) : local.ease;
    const baseMs = info.mod > 0 ? info.mod * 1000 : now;
    const dueAt = baseMs + interval * DAY_MS;

    updates.push({
      cardId: local.id,
      interval,
      ease,
      repetitions: info.reps,
      lapses: info.lapses,
      dueAt,
    });
  }
  return updates;
}
