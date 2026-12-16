import { useState } from "react";
import type { CardDeck } from "@verbatim/contract";
import { DEFAULT_ANKI_DECK } from "../anki/format";
import { errorMessage } from "../lib/api";
import { downloadBlob } from "../lib/download";
import { count } from "../lib/format";
import { Empty, ErrorText } from "../ui";

const STORAGE_DECK = "verbatim:anki-deck";

function readStorage(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors in private browsing.
  }
}

export function AnkiPanel({ deck }: { deck: CardDeck }) {
  const [deckName, setDeckName] = useState(() => readStorage(STORAGE_DECK, DEFAULT_ANKI_DECK));
  const [groupByLesson, setGroupByLesson] = useState(false);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [preserveSchedule, setPreserveSchedule] = useState(true);

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const modelAudioCount = deck.cards.filter((card) => card.annotation.model !== null).length;

  const updateDeckName = (value: string) => {
    setDeckName(value);
    writeStorage(STORAGE_DECK, value);
  };

  const downloadApkg = async () => {
    setBusy(true);
    setError(null);
    setStatus("Loading Anki packager…");
    try {
      const { buildAnkiApkg } = await import("../anki/apkg");
      const { blob, audioCount } = await buildAnkiApkg(deck.cards, {
        deckName: deckName.trim() || DEFAULT_ANKI_DECK,
        groupByLesson,
        includeAudio,
        preserveSchedule,
        onProgress: (done, total) => setStatus(`Packing ${done} of ${total}…`),
      });
      const day = new Date().toISOString().slice(0, 10);
      downloadBlob(blob, `verbatim-${day}.apkg`);
      setStatus(
        audioCount > 0
          ? `Downloaded ${count(deck.cards.length, "card")} with ${count(audioCount, "audio clip")}.`
          : `Downloaded ${count(deck.cards.length, "card")}.`,
      );
    } catch (cause) {
      setError(errorMessage(cause));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  };

  if (deck.cards.length === 0) {
    return (
      <Empty title="No cards to export">
        <p className="muted">Notes written on your lessons become flashcards ready for Anki.</p>
      </Empty>
    );
  }

  return (
    <section className="panel stack-sm">
      <h2>Export to Anki</h2>
      <p className="muted">
        Download {count(deck.cards.length, "flashcard")} as an Anki package (<code>.apkg</code>). Each card
        keeps a stable ID, so re-importing updates existing cards in Anki without duplicating them.
      </p>

      <label className="field">
        <span>Deck name</span>
        <input
          className="input anki-input"
          value={deckName}
          maxLength={120}
          placeholder={DEFAULT_ANKI_DECK}
          onChange={(event) => updateDeckName(event.target.value)}
        />
      </label>

      <div className="stack-sm">
        <label className="check">
          <input
            type="checkbox"
            checked={groupByLesson}
            onChange={(event) => setGroupByLesson(event.target.checked)}
          />
          <span>Group into subdecks by lesson (e.g. {deckName.trim() || DEFAULT_ANKI_DECK}::2026-12-15)</span>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={includeAudio}
            onChange={(event) => setIncludeAudio(event.target.checked)}
          />
          <span>Include tutor model audio ({count(modelAudioCount, "recording")} available)</span>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={preserveSchedule}
            onChange={(event) => setPreserveSchedule(event.target.checked)}
          />
          <span>Carry over current SM-2 intervals and ease factors</span>
        </label>
        {preserveSchedule && (
          <p className="muted small-print">
            Tick “Import any learning progress” when you import the file. Intervals carry over only the first
            time a card is imported. After that, Anki keeps its own schedule.
          </p>
        )}
      </div>

      <div className="row wrap">
        <button type="button" className="button primary" disabled={busy} onClick={() => void downloadApkg()}>
          {busy ? "Building .apkg…" : "Download .apkg"}
        </button>
      </div>
      {status && <p className="muted small-print">{status}</p>}
      <ErrorText>{error}</ErrorText>
    </section>
  );
}
