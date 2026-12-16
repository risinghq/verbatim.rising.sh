import { useMemo, useState } from "react";
import {
  ANNOTATION_TYPES,
  cardStage,
  formatInterval,
  type AnnotationType,
  type CardDeck,
  type DeckCard,
} from "@verbatim/contract";
import { api, errorMessage } from "../lib/api";
import { formatDate, formatDueIn } from "../lib/format";
import { CARD_STAGE, NOTE_TYPES } from "../lib/labels";
import { Badge, Empty, ErrorText, Link, MarkedLine } from "../ui";

type StatusFilter = "all" | "due" | "upcoming" | "new" | "mature";

export function DeckPanel({ deck, onReset }: { deck: CardDeck; onReset: () => Promise<void> }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<AnnotationType | "all">("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return deck.cards.filter((card) => {
      if (typeFilter !== "all" && card.annotation.type !== typeFilter) return false;
      if (status === "due" && card.dueAt > now) return false;
      if (status === "upcoming" && card.dueAt <= now) return false;
      if (status === "new" && cardStage(card) !== "new") return false;
      if (status === "mature" && cardStage(card) !== "mature") return false;
      if (q === "") return true;
      return (
        card.line.text.toLowerCase().includes(q) ||
        card.annotation.note.toLowerCase().includes(q) ||
        (card.annotation.correction?.toLowerCase().includes(q) ?? false) ||
        (card.lesson.title?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [deck.cards, now, query, status, typeFilter]);

  const reset = async (card: DeckCard) => {
    setBusyId(card.id);
    setError(null);
    try {
      await api.resetCard(card.id);
      await onReset();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  if (deck.cards.length === 0) {
    return (
      <Empty title="No flashcards yet">
        <p className="muted">Every note written on a lesson becomes a flashcard here.</p>
      </Empty>
    );
  }

  return (
    <section className="stack">
      <dl className="stats">
        <div className="stat">
          <dt>Due now</dt>
          <dd>{deck.counts.due}</dd>
        </div>
        <div className="stat">
          <dt>New</dt>
          <dd>{deck.counts.newCards}</dd>
        </div>
        <div className="stat">
          <dt>Learning</dt>
          <dd>{deck.counts.learning}</dd>
        </div>
        <div className="stat">
          <dt>Mature</dt>
          <dd>{deck.counts.mature}</dd>
        </div>
      </dl>

      <div className="stack-sm">
        <div className="row wrap">
          <input
            className="input grow"
            type="search"
            aria-label="Filter flashcards"
            placeholder="Search lines, notes, corrections or lessons…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            className="input deck-select"
            aria-label="Filter by schedule"
            value={status}
            onChange={(event) => setStatus(event.target.value as StatusFilter)}
          >
            <option value="all">All ({deck.counts.total})</option>
            <option value="due">Due now ({deck.counts.due})</option>
            <option value="upcoming">Upcoming ({deck.counts.total - deck.counts.due})</option>
            <option value="new">New ({deck.counts.newCards})</option>
            <option value="mature">Mature ({deck.counts.mature})</option>
          </select>
        </div>
        <div className="row wrap" role="radiogroup" aria-label="Filter by note type">
          <button
            type="button"
            role="radio"
            className="chip"
            aria-checked={typeFilter === "all"}
            onClick={() => setTypeFilter("all")}
          >
            All types
          </button>
          {ANNOTATION_TYPES.map((type) => {
            const meta = NOTE_TYPES[type];
            return (
              <button
                key={type}
                type="button"
                role="radio"
                className="chip"
                data-tone={meta.tone}
                aria-checked={typeFilter === type}
                onClick={() => setTypeFilter(type)}
              >
                {meta.label}
              </button>
            );
          })}
        </div>
      </div>

      <ErrorText>{error}</ErrorText>

      {filtered.length === 0 ? (
        <Empty title="No matching flashcards">
          <p className="muted">Try clearing a filter or search term.</p>
        </Empty>
      ) : (
        <ul className="list">
          {filtered.map((card) => {
            const type = NOTE_TYPES[card.annotation.type];
            const stage = CARD_STAGE[cardStage(card)];
            const isDue = card.dueAt <= now;
            return (
              <li key={card.id} className="list-row align-start deck-row">
                <div className="list-main stack-sm">
                  <div className="row wrap">
                    <Badge tone={type.tone}>{type.label}</Badge>
                    <Badge tone={stage.tone}>{stage.label}</Badge>
                    <span className="muted small-print">
                      <Link href={`/lessons/${card.lesson.id}`}>
                        {card.lesson.title || formatDate(card.lesson.startedAt)}
                      </Link>
                      {" · "}
                      {isDue ? "Due now" : `Due ${formatDueIn(card.dueAt, now)}`}
                      {card.interval > 0 && ` · ${formatInterval(card.interval)}`}
                      {` · ease ${card.ease.toFixed(2)}`}
                      {card.repetitions > 0 && ` · ${card.repetitions} reps`}
                      {card.lapses > 0 && ` · ${card.lapses} lapses`}
                    </span>
                  </div>
                  <p className="deck-line">
                    <MarkedLine
                      text={card.line.text}
                      start={card.annotation.charStart}
                      end={card.annotation.charEnd}
                    />
                  </p>
                  {card.annotation.correction && (
                    <p className="small-print">
                      <strong>Say:</strong> “{card.annotation.correction}”
                    </p>
                  )}
                  {card.annotation.note && <p className="muted small-print">{card.annotation.note}</p>}
                </div>
                {card.lastReviewedAt !== null && (
                  <button
                    type="button"
                    className="button quiet small"
                    disabled={busyId === card.id}
                    title="Reset schedule so this card returns to today's queue"
                    onClick={() => void reset(card)}
                  >
                    {busyId === card.id ? "Resetting…" : "Reset"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
