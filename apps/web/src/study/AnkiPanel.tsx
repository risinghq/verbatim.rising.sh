import { createSignal, Show } from "solid-js";
import { Input } from "@risinghq/ui/solid/field";
import type { CardDeck } from "../shared/study";
import { DEFAULT_ANKI_DECK } from "../anki/format";
import { errorMessage } from "../lib/api";
import { downloadBlob } from "../lib/download";
import { count } from "../lib/format";
import { Button } from "../ui/Button";
import { Empty } from "../ui/Empty";
import { ErrorText } from "../ui/ErrorText";
import { Field } from "../ui/Field";
import { Panel } from "../ui/Panel";
import styles from "./AnkiPanel.module.css";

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
      <Panel as="section" class="stack-sm">
        <p>
          Download {count(cards().length, "card")} as a file for Anki. Importing a newer file later updates
          the same cards.
        </p>
        <details>
          <summary>Options</summary>
          <div class={["stack-sm", styles.options]}>
            <Field label="Deck name">
              <Input
                class={styles.name}
                value={typedName()}
                maxlength={120}
                placeholder={DEFAULT_ANKI_DECK}
                onInput={(event) => {
                  setTypedName(event.currentTarget.value);
                  saveDeckName(event.currentTarget.value);
                }}
              />
            </Field>
            <label class={styles.check}>
              <input
                type="checkbox"
                checked={groupByLesson()}
                onChange={(event) => setGroupByLesson(event.currentTarget.checked)}
              />
              <span>One subdeck for each lesson</span>
            </label>
            <label class={styles.check}>
              <input
                type="checkbox"
                checked={includeAudio()}
                onChange={(event) => setIncludeAudio(event.currentTarget.checked)}
              />
              <span>Include the tutor's recordings ({modelAudioCount()})</span>
            </label>
            <label class={styles.check}>
              <input
                type="checkbox"
                checked={preserveSchedule()}
                onChange={(event) => setPreserveSchedule(event.currentTarget.checked)}
              />
              <span>Keep each card's schedule</span>
            </label>
            <Show when={preserveSchedule()}>
              <p class="muted small-print">
                In Anki, tick “Import any learning progress” when you import the file. A card brings its
                schedule only the first time. After that, Anki keeps its own.
              </p>
            </Show>
          </div>
        </details>

        <div class="row wrap">
          <Button variant="primary" disabled={busy()} onClick={() => void downloadApkg()}>
            {busy() ? "Preparing…" : "Download for Anki"}
          </Button>
        </div>
        <Show when={status()}>{(text) => <p class="muted small-print">{text()}</p>}</Show>
        <ErrorText>{error()}</ErrorText>
      </Panel>
    </Show>
  );
}
