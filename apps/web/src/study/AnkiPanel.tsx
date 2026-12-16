import { createSignal, Show } from "solid-js";
import type { CardDeck } from "@verbatim/contract";
import { DEFAULT_ANKI_DECK } from "../anki/format";
import { errorMessage } from "../lib/api";
import { downloadBlob } from "../lib/download";
import { count } from "../lib/format";
import { Empty, ErrorText } from "../ui";

const STORAGE_DECK = "verbatim:anki-deck";

function readDeckName(): string {
  try {
    return localStorage.getItem(STORAGE_DECK) ?? DEFAULT_ANKI_DECK;
  } catch {
    return DEFAULT_ANKI_DECK;
  }
}

function saveDeckName(value: string) {
  try {
    localStorage.setItem(STORAGE_DECK, value);
  } catch {
    // Ignore storage errors in private browsing.
  }
}

export function AnkiPanel(props: { deck: CardDeck }) {
  const [typedName, setTypedName] = createSignal(readDeckName());
  const [groupByLesson, setGroupByLesson] = createSignal(false);
  const [includeAudio, setIncludeAudio] = createSignal(true);
  const [preserveSchedule, setPreserveSchedule] = createSignal(true);
  const [busy, setBusy] = createSignal(false);
  const [status, setStatus] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  const deckName = () => typedName().trim() || DEFAULT_ANKI_DECK;
  const cards = () => props.deck.cards;
  const modelAudioCount = () => cards().filter((card) => card.annotation.model !== null).length;

  // Not a createTask: an action would hold the packing progress back until the end.
  const downloadApkg = async () => {
    const exported = cards();
    const options = {
      deckName: deckName(),
      groupByLesson: groupByLesson(),
      includeAudio: includeAudio(),
      preserveSchedule: preserveSchedule(),
      onProgress: (done: number, total: number) => setStatus(`Packing ${done} of ${total}…`),
    };
    setBusy(true);
    setError(null);
    setStatus("Loading Anki packager…");
    try {
      const { buildAnkiApkg } = await import("../anki/apkg");
      const { blob, audioCount } = await buildAnkiApkg(exported, options);
      downloadBlob(blob, `verbatim-${new Date().toISOString().slice(0, 10)}.apkg`);
      const clips = audioCount > 0 ? ` with ${count(audioCount, "audio clip")}` : "";
      setStatus(`Downloaded ${count(exported.length, "card")}${clips}.`);
    } catch (cause) {
      setError(errorMessage(cause));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Show
      when={cards().length > 0}
      fallback={
        <Empty title="No cards to export">
          <p class="muted">Notes written on your lessons become flashcards ready for Anki.</p>
        </Empty>
      }
    >
      <section class="panel stack-sm">
        <h2>Export to Anki</h2>
        <p class="muted">
          Download {count(cards().length, "flashcard")} as an Anki package (<code>.apkg</code>). Each card
          keeps a stable ID, so re-importing updates existing cards in Anki without duplicating them.
        </p>

        <label class="field">
          <span>Deck name</span>
          <input
            class="input anki-input"
            value={typedName()}
            maxlength={120}
            placeholder={DEFAULT_ANKI_DECK}
            onInput={(event) => {
              setTypedName(event.currentTarget.value);
              saveDeckName(event.currentTarget.value);
            }}
          />
        </label>

        <div class="stack-sm">
          <label class="check">
            <input
              type="checkbox"
              checked={groupByLesson()}
              onChange={(event) => setGroupByLesson(event.currentTarget.checked)}
            />
            <span>Group into subdecks by lesson (e.g. {deckName()}::2026-12-15)</span>
          </label>
          <label class="check">
            <input
              type="checkbox"
              checked={includeAudio()}
              onChange={(event) => setIncludeAudio(event.currentTarget.checked)}
            />
            <span>Include tutor model audio ({count(modelAudioCount(), "recording")} available)</span>
          </label>
          <label class="check">
            <input
              type="checkbox"
              checked={preserveSchedule()}
              onChange={(event) => setPreserveSchedule(event.currentTarget.checked)}
            />
            <span>Carry over current SM-2 intervals and ease factors</span>
          </label>
          <Show when={preserveSchedule()}>
            <p class="muted small-print">
              Tick “Import any learning progress” when you import the file. Intervals carry over only the
              first time a card is imported. After that, Anki keeps its own schedule.
            </p>
          </Show>
        </div>

        <div class="row wrap">
          <button type="button" class="button primary" disabled={busy()} onClick={() => void downloadApkg()}>
            {busy() ? "Building .apkg…" : "Download .apkg"}
          </button>
        </div>
        <Show when={status()}>{(text) => <p class="muted small-print">{text()}</p>}</Show>
        <ErrorText>{error()}</ErrorText>
      </section>
    </Show>
  );
}
