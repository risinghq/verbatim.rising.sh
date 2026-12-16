import { useMemo, useState } from "react";
import {
  applyReview,
  cardStage,
  formatInterval,
  takesRetry,
  type AnnotationType,
  type DueCard,
  type Grade,
  type Me,
} from "@verbatim/contract";
import { api, errorMessage } from "../lib/api";
import { formatDate, formatDueIn } from "../lib/format";
import { CARD_PROMPTS, CARD_STAGE, GRADES, NOTE_TYPES } from "../lib/labels";
import { useClipPlayer } from "../lib/useClipPlayer";
import { useKeys } from "../lib/useKeys";
import { usePoll, useResource } from "../lib/useResource";
import { isScoring, TakeRecorder, TakeRow } from "../review/Takes";
import { Badge, Empty, ErrorText, Link, MarkedLine, PageHeader, Pending } from "../ui";
import { AnkiPanel } from "./AnkiPanel";
import { DeckPanel } from "./DeckPanel";

const SCORING_POLL_MS = 4000;
const FLASHCARD_MODE_KEY = "verbatim:flashcard-mode";
const EMPTY_DUE: DueCard[] = [];

type ReviewTab = "study" | "deck" | "anki";

function loadFlashcardMode(): boolean {
  try {
    return localStorage.getItem(FLASHCARD_MODE_KEY) !== "all";
  } catch {
    return true;
  }
}

function saveFlashcardMode(enabled: boolean) {
  try {
    localStorage.setItem(FLASHCARD_MODE_KEY, enabled ? "flashcard" : "all");
  } catch {
    // Ignore storage errors in private browsing.
  }
}

/** Spaced-repetition flashcard study queue, full deck browser, and Anki export. */
export function QueuePage({ me }: { me: Me }) {
  const queue = useResource(api.queue);
  const [tab, setTab] = useState<ReviewTab>("study");
  const [done, setDone] = useState(0);
  const [typeFilter, setTypeFilter] = useState<AnnotationType | "all">("all");
  const [flashcardMode, setFlashcardMode] = useState(loadFlashcardMode);

  const dueCards = queue.data?.due ?? EMPTY_DUE;
  const availableTypes = useMemo(() => {
    const seen = new Set<AnnotationType>();
    for (const item of dueCards) seen.add(item.annotation.type);
    return [...seen];
  }, [dueCards]);

  const activeFilter = typeFilter !== "all" && availableTypes.includes(typeFilter) ? typeFilter : "all";
  const filteredDue = useMemo(
    () =>
      activeFilter === "all" ? dueCards : dueCards.filter((item) => item.annotation.type === activeFilter),
    [activeFilter, dueCards],
  );

  const card = filteredDue[0] ?? null;
  const scoring = card ? isScoring(card.retries) : false;
  usePoll(queue.reload, tab === "study" && scoring ? SCORING_POLL_MS : null);

  const toggleFlashcardMode = () => {
    setFlashcardMode((prev) => {
      const next = !prev;
      saveFlashcardMode(next);
      return next;
    });
  };

  if (!queue.data) {
    return (
      <>
        <PageHeader title="Review" />
        <Pending error={queue.error} />
      </>
    );
  }

  const total = done + queue.data.due.length;
  const { upcoming } = queue.data;
  const deckTotal = queue.data.due.length + upcoming.total;

  return (
    <>
      <PageHeader title="Review">
        {tab === "study" && total > 0 && (
          <span className="muted">
            {done} of {total} done today
          </span>
        )}
        {tab === "study" && card && (
          <button
            type="button"
            className="button quiet small"
            aria-pressed={flashcardMode}
            onClick={toggleFlashcardMode}
          >
            {flashcardMode ? "Flashcard mode" : "Show all"}
          </button>
        )}
      </PageHeader>

      <div className="tabs" role="tablist" aria-label="Review sections">
        <button
          type="button"
          role="tab"
          className="tab"
          aria-selected={tab === "study"}
          onClick={() => setTab("study")}
        >
          Study {queue.data.due.length}
        </button>
        <button
          type="button"
          role="tab"
          className="tab"
          aria-selected={tab === "deck"}
          onClick={() => setTab("deck")}
        >
          Deck {deckTotal}
        </button>
        <button
          type="button"
          role="tab"
          className="tab"
          aria-selected={tab === "anki"}
          onClick={() => setTab("anki")}
        >
          Anki
        </button>
      </div>

      {tab === "study" && (
        <>
          {availableTypes.length > 1 && (
            <div className="row wrap card-filters" role="radiogroup" aria-label="Filter due cards">
              <button
                type="button"
                role="radio"
                className="chip"
                aria-checked={activeFilter === "all"}
                onClick={() => setTypeFilter("all")}
              >
                All ({dueCards.length})
              </button>
              {availableTypes.map((type) => {
                const meta = NOTE_TYPES[type];
                const n = dueCards.filter((item) => item.annotation.type === type).length;
                return (
                  <button
                    key={type}
                    type="button"
                    role="radio"
                    className="chip"
                    data-tone={meta.tone}
                    aria-checked={activeFilter === type}
                    onClick={() => setTypeFilter(type)}
                  >
                    {meta.label} ({n})
                  </button>
                );
              })}
            </div>
          )}

          {card ? (
            <CardView
              key={card.id}
              card={card}
              me={me}
              flashcardMode={flashcardMode}
              reload={queue.reload}
              onGraded={async () => {
                await queue.reload();
                setDone((count) => count + 1);
              }}
            />
          ) : (
            <Empty title={done > 0 ? "All done for today" : "Nothing to review"}>
              <p className="muted">
                {upcoming.nextDueAt === null ? (
                  "Cards come from the notes on your lessons."
                ) : (
                  <NextDue at={upcoming.nextDueAt} withinWeek={upcoming.withinWeek} />
                )}
              </p>
              {deckTotal > 0 && (
                <div className="row wrap">
                  <button type="button" className="button" onClick={() => setTab("deck")}>
                    Browse {deckTotal} cards
                  </button>
                  <button type="button" className="button quiet" onClick={() => setTab("anki")}>
                    Export to Anki
                  </button>
                </div>
              )}
            </Empty>
          )}
        </>
      )}

      {tab === "deck" && <DeckTab onQueueChanged={queue.reload} />}

      {tab === "anki" && <AnkiTab />}
    </>
  );
}

/** Loads the full deck only when the Deck tab is opened. */
function DeckTab({ onQueueChanged }: { onQueueChanged: () => Promise<void> }) {
  const deck = useResource(() => api.deck());
  if (!deck.data) return <Pending error={deck.error} />;
  return (
    <DeckPanel
      deck={deck.data}
      onReset={async () => {
        await Promise.all([deck.reload(), onQueueChanged()]);
      }}
    />
  );
}

/** Loads the full deck only when the Anki export tab is opened. */
function AnkiTab() {
  const deck = useResource(() => api.deck());
  if (!deck.data) return <Pending error={deck.error} />;
  return <AnkiPanel deck={deck.data} />;
}

function NextDue({ at, withinWeek }: { at: number; withinWeek: number }) {
  const [now] = useState(() => Date.now());
  return (
    <>
      The next card is due {formatDueIn(at, now)}. {withinWeek} come due this week.
    </>
  );
}

function CardView(props: {
  card: DueCard;
  me: Me;
  flashcardMode: boolean;
  reload: () => Promise<void>;
  onGraded: () => Promise<void>;
}) {
  const { card, flashcardMode } = props;
  const player = useClipPlayer(card.lesson.audio);
  const [revealed, setRevealed] = useState(!flashcardMode);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());

  const showBack = !flashcardMode || revealed;
  const type = NOTE_TYPES[card.annotation.type];
  const stage = CARD_STAGE[cardStage(card)];
  const canPlay = player.status === "ready" && player.available(card.line);
  const canRetry = takesRetry(card.annotation);

  const previews = useMemo(
    () =>
      GRADES.map((option) => ({
        ...option,
        nextInterval: formatInterval(applyReview(card, option.grade as Grade, now).interval),
      })),
    [card, now],
  );

  const playOriginal = () => {
    if (player.playing) player.stop();
    else player.play(card.id, card.line);
  };

  const grade = async (value: number) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.grade(card.id, value);
      await props.onGraded();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  };

  useKeys((key) => {
    if (key === " " && canPlay) {
      playOriginal();
      return true;
    }
    if (!showBack && (key === "Enter" || key === "f")) {
      setRevealed(true);
      return true;
    }
    if (showBack) {
      const match = GRADES.find((option) => option.key === key);
      if (match) {
        void grade(match.grade);
        return true;
      }
    }
    return false;
  });

  return (
    <article className="panel stack card">
      <audio ref={player.audioRef} preload="auto" hidden />
      <header className="row wrap">
        <Badge tone={type.tone} title={type.hint}>
          {type.label}
        </Badge>
        <Badge tone={stage.tone}>{stage.label}</Badge>
        <span className="muted">
          From{" "}
          <Link href={`/lessons/${card.lesson.id}`}>
            {card.lesson.title || formatDate(card.lesson.startedAt)}
          </Link>
          {card.annotation.authorName && `, noted by ${card.annotation.authorName}`}
        </span>
      </header>

      <blockquote className="card-line">
        <MarkedLine text={card.line.text} start={card.annotation.charStart} end={card.annotation.charEnd} />
      </blockquote>

      {!showBack && <p className="muted small-print">{CARD_PROMPTS[card.annotation.type]}</p>}

      <div className="row wrap">
        <button type="button" className="button" disabled={!canPlay} onClick={playOriginal}>
          {player.playing ? "Stop" : "Play original"} <kbd>space</kbd>
        </button>
        {player.status === "loading" && <span className="muted">Loading the recording…</span>}
        {player.status === "absent" && <span className="muted">This lesson has no recording.</span>}
        {player.status === "ready" && !player.available(card.line) && (
          <span className="muted">This line falls outside the recording.</span>
        )}
        <ErrorText>{player.error}</ErrorText>
      </div>

      {(canRetry || card.retries.length > 0) && (
        <Retries card={card} me={props.me} canRecord={canRetry} reload={props.reload} />
      )}

      {!showBack ? (
        <div className="card-reveal">
          <button type="button" className="button primary large" onClick={() => setRevealed(true)}>
            Show answer <kbd>Enter</kbd>
          </button>
        </div>
      ) : (
        <div className="stack card-back">
          {card.annotation.correction && (
            <p className="card-correction">
              <span className="muted">Say:</span> “{card.annotation.correction}”
            </p>
          )}
          {card.annotation.note && <p className="card-note">{card.annotation.note}</p>}
          {!card.annotation.correction && !card.annotation.note && (
            <p className="muted">Compare your attempt with the original recording.</p>
          )}
          {card.annotation.model && (
            <div className="row wrap model-take">
              <span className="muted">Hear it said by {card.annotation.authorName ?? "your partner"}:</span>
              <audio src={card.annotation.model.url} controls preload="none" />
            </div>
          )}
          <div className="stack-sm">
            <p className="muted">How well can you say it now?</p>
            <div className="grade-grid">
              {previews.map((option) => (
                <button
                  key={option.grade}
                  type="button"
                  className="button grade"
                  disabled={busy}
                  title={option.hint}
                  onClick={() => void grade(option.grade)}
                >
                  <span>
                    {option.label} <kbd>{option.key}</kbd>
                  </span>
                  <span className="grade-interval">{option.nextInterval}</span>
                </button>
              ))}
            </div>
            <ErrorText>{error}</ErrorText>
          </div>
        </div>
      )}
    </article>
  );
}

function Retries({
  card,
  me,
  canRecord,
  reload,
}: {
  card: DueCard;
  me: Me;
  canRecord: boolean;
  reload: () => Promise<void>;
}) {
  return (
    <section className="stack-sm takes">
      <h2>Say it again</h2>
      {canRecord && (
        <TakeRecorder
          label="Record a take"
          save={async (blob, durationMs) => {
            await api.saveRetry(card.id, blob, durationMs);
            await reload();
          }}
        />
      )}
      {card.retries.length > 0 && (
        <ul className="list">
          {card.retries.map((retry) => (
            <TakeRow
              key={retry.id}
              take={retry}
              canDelete={retry.recordedBy === me.id}
              remove={async () => {
                await api.removeRetry(retry.id);
                await reload();
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
