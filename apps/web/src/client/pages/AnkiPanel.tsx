import { useState } from "react";
import { DEFAULT_ANKI_DECK, type CardDeck } from "@verbatim/contract";
import { api, errorMessage } from "../lib/api";
import {
  DEFAULT_ANKI_CONNECT_URL,
  pullProgressFromAnki,
  pushDeckToAnki,
  testAnkiConnect,
} from "../lib/ankiConnect";
import { count } from "../lib/format";
import { Empty, ErrorText } from "../ui";

const STORAGE_DECK = "verbatim:anki-deck";
const STORAGE_URL = "verbatim:anki-connect-url";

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

function triggerDownload(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

export function AnkiPanel({
  deck,
  lessonId,
  onSynced,
}: {
  deck: CardDeck;
  lessonId?: string;
  onSynced: () => Promise<void>;
}) {
  const [deckName, setDeckName] = useState(() => readStorage(STORAGE_DECK, DEFAULT_ANKI_DECK));
  const [groupByLesson, setGroupByLesson] = useState(false);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [preserveSchedule, setPreserveSchedule] = useState(true);

  const [apkgBusy, setApkgBusy] = useState(false);
  const [apkgStatus, setApkgStatus] = useState<string | null>(null);
  const [apkgError, setApkgError] = useState<string | null>(null);

  const [connectUrl, setConnectUrl] = useState(() => readStorage(STORAGE_URL, DEFAULT_ANKI_CONNECT_URL));
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectStatus, setConnectStatus] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  const modelAudioCount = deck.cards.filter((card) => card.annotation.model !== null).length;

  const updateDeckName = (value: string) => {
    setDeckName(value);
    writeStorage(STORAGE_DECK, value);
  };

  const updateConnectUrl = (value: string) => {
    setConnectUrl(value);
    writeStorage(STORAGE_URL, value);
  };

  const downloadApkg = async () => {
    setApkgBusy(true);
    setApkgError(null);
    setApkgStatus("Loading Anki packager…");
    try {
      const { buildAnkiApkg } = await import("../lib/ankiApkg");
      const { blob, audioCount } = await buildAnkiApkg(deck.cards, {
        deckName: deckName.trim() || DEFAULT_ANKI_DECK,
        groupByLesson,
        includeAudio,
        preserveSchedule,
        onProgress: (done, total) => setApkgStatus(`Packing ${done} of ${total}…`),
      });
      const day = new Date().toISOString().slice(0, 10);
      triggerDownload(blob, `verbatim-${day}.apkg`);
      setApkgStatus(
        audioCount > 0
          ? `Downloaded ${count(deck.cards.length, "card")} with ${count(audioCount, "audio clip")}.`
          : `Downloaded ${count(deck.cards.length, "card")}.`,
      );
    } catch (cause) {
      setApkgError(errorMessage(cause));
      setApkgStatus(null);
    } finally {
      setApkgBusy(false);
    }
  };

  const checkConnection = async () => {
    setConnectBusy(true);
    setConnectError(null);
    setConnectStatus(null);
    try {
      const version = await testAnkiConnect(connectUrl.trim() || DEFAULT_ANKI_CONNECT_URL);
      setConnectStatus(`Connected to AnkiConnect v${version}.`);
    } catch (cause) {
      setConnectError(errorMessage(cause));
    } finally {
      setConnectBusy(false);
    }
  };

  const pushToAnki = async () => {
    setConnectBusy(true);
    setConnectError(null);
    setConnectStatus("Syncing cards to Anki…");
    try {
      const result = await pushDeckToAnki(deck.cards, {
        url: connectUrl.trim() || DEFAULT_ANKI_CONNECT_URL,
        deckName: deckName.trim() || DEFAULT_ANKI_DECK,
        groupByLesson,
        includeAudio,
        onProgress: (done, total) => setConnectStatus(`Syncing ${done} of ${total}…`),
      });
      const parts = [`${result.added} added`, `${result.updated} updated`, `${result.unchanged} unchanged`];
      if (result.audioUploaded > 0) parts.push(`${count(result.audioUploaded, "audio clip")} uploaded`);
      setConnectStatus(`Synced to Anki: ${parts.join(", ")}.`);
    } catch (cause) {
      setConnectError(errorMessage(cause));
      setConnectStatus(null);
    } finally {
      setConnectBusy(false);
    }
  };

  const pullFromAnki = async () => {
    setConnectBusy(true);
    setConnectError(null);
    setConnectStatus("Reading review progress from Anki…");
    try {
      const updates = await pullProgressFromAnki(deck.cards, connectUrl.trim() || DEFAULT_ANKI_CONNECT_URL);
      if (updates.length === 0) {
        setConnectStatus("No reviewed Verbatim cards found in Anki yet.");
      } else {
        const res = await api.syncAnki(updates);
        await onSynced();
        setConnectStatus(`Updated schedules for ${count(res.updated, "card")} from Anki.`);
      }
    } catch (cause) {
      setConnectError(errorMessage(cause));
      setConnectStatus(null);
    } finally {
      setConnectBusy(false);
    }
  };

  if (deck.cards.length === 0) {
    return (
      <Empty title="No cards to export">
        <p className="muted">Notes written on your lessons become flashcards ready for Anki.</p>
      </Empty>
    );
  }

  const tsvHref = api.ankiTsvUrl({
    lessonId,
    deck: deckName.trim() || DEFAULT_ANKI_DECK,
    groupByLesson,
  });

  return (
    <div className="stack">
      <section className="panel stack-sm">
        <h2>Export to Anki</h2>
        <p className="muted">
          Download {count(deck.cards.length, "flashcard")} as an Anki package (<code>.apkg</code>) or text
          file (<code>.tsv</code>). Re-importing updates existing cards without duplicating them.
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
            <span>
              Group into subdecks by lesson (e.g. {deckName.trim() || DEFAULT_ANKI_DECK}::2026-12-15)
            </span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={includeAudio}
              onChange={(event) => setIncludeAudio(event.target.checked)}
            />
            <span>
              Include tutor model audio in <code>.apkg</code> ({count(modelAudioCount, "recording")}{" "}
              available)
            </span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={preserveSchedule}
              onChange={(event) => setPreserveSchedule(event.target.checked)}
            />
            <span>Carry over current SM-2 intervals and ease factors</span>
          </label>
        </div>

        <div className="row wrap">
          <button
            type="button"
            className="button primary"
            disabled={apkgBusy}
            onClick={() => void downloadApkg()}
          >
            {apkgBusy ? "Building .apkg…" : "Download .apkg"}
          </button>
          <a href={tsvHref} className="button" download>
            Download .tsv
          </a>
        </div>
        {apkgStatus && <p className="muted small-print">{apkgStatus}</p>}
        <ErrorText>{apkgError}</ErrorText>
      </section>

      <section className="panel stack-sm">
        <h2>Sync with Anki Desktop</h2>
        <p className="muted">
          Connect directly to a running Anki Desktop instance via the <strong>AnkiConnect</strong> add-on to
          push cards and pull your review schedules back.
        </p>

        <label className="field">
          <span>AnkiConnect address</span>
          <input
            className="input anki-input"
            value={connectUrl}
            spellCheck={false}
            placeholder={DEFAULT_ANKI_CONNECT_URL}
            onChange={(event) => updateConnectUrl(event.target.value)}
          />
        </label>

        <div className="row wrap">
          <button
            type="button"
            className="button"
            disabled={connectBusy}
            onClick={() => void checkConnection()}
          >
            Test connection
          </button>
          <button
            type="button"
            className="button primary"
            disabled={connectBusy}
            onClick={() => void pushToAnki()}
          >
            Push {count(deck.cards.length, "card")} to Anki
          </button>
          <button type="button" className="button" disabled={connectBusy} onClick={() => void pullFromAnki()}>
            Pull progress from Anki
          </button>
        </div>
        {connectStatus && <p className="muted small-print">{connectStatus}</p>}
        <ErrorText>{connectError}</ErrorText>

        <details className="anki-setup">
          <summary className="muted small-print">AnkiConnect setup instructions</summary>
          <ol className="anki-steps small-print muted">
            <li>
              In Anki Desktop, open <strong>Tools → Add-ons → Get Add-ons…</strong> and install code{" "}
              <code>2055492159</code>.
            </li>
            <li>
              Open <strong>AnkiConnect → Config</strong> and add <code>{location.origin}</code> to{" "}
              <code>webCorsOriginList</code>.
            </li>
            <li>
              Restart Anki and click <strong>Test connection</strong> above.
            </li>
          </ol>
        </details>
      </section>
    </div>
  );
}
