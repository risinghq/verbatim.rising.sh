import { createMemo, createSignal, For, Show } from "solid-js";
import {
  ANNOTATION_TYPES,
  cardStage,
  formatInterval,
  type AnnotationType,
  type CardDeck,
  type DeckCard,
} from "@verbatim/contract";
import { resetCard } from "../data/study";
import { createTask } from "../lib/data";
import { formatDate, formatDueIn } from "../lib/format";
import { CARD_STAGE, NOTE_TYPES } from "../lib/labels";
import { SyllableMarks } from "../review/Syllables";
import { Badge, Empty, ErrorText, MarkedLine } from "../ui";

type StatusFilter = "all" | "due" | "upcoming" | "new" | "mature";

const hasStatus = (card: DeckCard, status: StatusFilter, now: number) => {
  if (status === "all") return true;
  if (status === "due") return card.dueAt <= now;
  if (status === "upcoming") return card.dueAt > now;
  return cardStage(card) === status;
};

const mentions = (card: DeckCard, words: string) =>
  [card.line.text, card.annotation.note, card.annotation.correction, card.lesson.title].some((text) =>
    text?.toLowerCase().includes(words),
  );

export function DeckPanel(props: { deck: CardDeck; onReset: () => void }) {
  const now = Date.now();
  const [query, setQuery] = createSignal("");
  const [status, setStatus] = createSignal<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = createSignal<AnnotationType | "all">("all");
  const [resettingId, setResettingId] = createSignal<string | null>(null);
  const resetting = createTask();

  const filtered = createMemo(() => {
    const words = query().trim().toLowerCase();
    return props.deck.cards.filter(
      (card) =>
        (typeFilter() === "all" || card.annotation.type === typeFilter()) &&
        hasStatus(card, status(), now) &&
        mentions(card, words),
    );
  });
  const reset = (id: string) => {
    setResettingId(id);
    void resetting.run(() => resetCard(id), props.onReset);
  };

  return (
    <Show
      when={props.deck.cards.length > 0}
      fallback={
        <Empty title="No flashcards yet">
          <p class="muted">Every note written on a lesson becomes a flashcard here.</p>
        </Empty>
      }
    >
      <section class="stack">
        <dl class="stats">
          <div class="stat">
            <dt>Due now</dt>
            <dd>{props.deck.counts.due}</dd>
          </div>
          <div class="stat">
            <dt>New</dt>
            <dd>{props.deck.counts.newCards}</dd>
          </div>
          <div class="stat">
            <dt>Learning</dt>
            <dd>{props.deck.counts.learning}</dd>
          </div>
          <div class="stat">
            <dt>Mature</dt>
            <dd>{props.deck.counts.mature}</dd>
          </div>
        </dl>

        <div class="stack-sm">
          <div class="row wrap">
            <input
              class="input grow"
              type="search"
              aria-label="Filter flashcards"
              placeholder="Search lines, notes, corrections or lessons…"
              value={query()}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
            <select
              class="input deck-select"
              aria-label="Filter by schedule"
              value={status()}
              onChange={(event) => setStatus(event.currentTarget.value as StatusFilter)}
            >
              <option value="all">All ({props.deck.counts.total})</option>
              <option value="due">Due now ({props.deck.counts.due})</option>
              <option value="upcoming">Upcoming ({props.deck.counts.total - props.deck.counts.due})</option>
              <option value="new">New ({props.deck.counts.newCards})</option>
              <option value="mature">Mature ({props.deck.counts.mature})</option>
            </select>
          </div>
          <div class="row wrap" role="radiogroup" aria-label="Filter by note type">
            <button
              type="button"
              role="radio"
              class="chip"
              aria-checked={typeFilter() === "all" ? "true" : "false"}
              onClick={() => setTypeFilter("all")}
            >
              All types
            </button>
            <For each={ANNOTATION_TYPES}>
              {(type) => (
                <button
                  type="button"
                  role="radio"
                  class="chip"
                  data-tone={NOTE_TYPES[type].tone}
                  aria-checked={typeFilter() === type ? "true" : "false"}
                  onClick={() => setTypeFilter(type)}
                >
                  {NOTE_TYPES[type].label}
                </button>
              )}
            </For>
          </div>
        </div>

        <ErrorText>{resetting.error()}</ErrorText>

        <Show
          when={filtered().length > 0}
          fallback={
            <Empty title="No matching flashcards">
              <p class="muted">Try clearing a filter or search term.</p>
            </Empty>
          }
        >
          <ul class="list">
            <For each={filtered()} keyed={(card) => card.id}>
              {(card) => (
                <DeckRow
                  card={card()}
                  now={now}
                  resetting={resetting.busy() && resettingId() === card().id}
                  onReset={() => reset(card().id)}
                />
              )}
            </For>
          </ul>
        </Show>
      </section>
    </Show>
  );
}

/** "Due now · 3 days · ease 2.50 · 2 reps" */
function schedule(card: DeckCard, now: number): string {
  const parts = [card.dueAt <= now ? "Due now" : `Due ${formatDueIn(card.dueAt, now)}`];
  if (card.interval > 0) parts.push(formatInterval(card.interval));
  parts.push(`ease ${card.ease.toFixed(2)}`);
  if (card.repetitions > 0) parts.push(`${card.repetitions} reps`);
  if (card.lapses > 0) parts.push(`${card.lapses} lapses`);
  return parts.join(" · ");
}

function DeckRow(props: { card: DeckCard; now: number; resetting: boolean; onReset: () => void }) {
  const note = () => props.card.annotation;
  const type = () => NOTE_TYPES[note().type];
  const stage = () => CARD_STAGE[cardStage(props.card)];
  return (
    <li class="list-row align-start deck-row">
      <div class="list-main stack-sm">
        <div class="row wrap">
          <Badge tone={type().tone}>{type().label}</Badge>
          <Badge tone={stage().tone}>{stage().label}</Badge>
          <span class="muted small-print">
            <a href={`/lessons/${props.card.lesson.id}`}>
              {props.card.lesson.title || formatDate(props.card.lesson.startedAt)}
            </a>
            {` · ${schedule(props.card, props.now)}`}
          </span>
        </div>
        <p class="deck-line">
          <MarkedLine text={props.card.line.text} start={note().charStart} end={note().charEnd} />
        </p>
        <Show when={note().syllables}>
          {(syllables) => (
            <p class="small-print">
              <SyllableMarks value={syllables()} tone={type().tone} />
            </p>
          )}
        </Show>
        <Show when={note().correction}>
          {(correction) => (
            <p class="small-print">
              <strong>Say:</strong> “{correction()}”
            </p>
          )}
        </Show>
        <Show when={note().note}>{(text) => <p class="muted small-print">{text()}</p>}</Show>
      </div>
      <Show when={props.card.lastReviewedAt !== null}>
        <button
          type="button"
          class="button quiet small"
          disabled={props.resetting}
          title="Reset schedule so this card returns to today's queue"
          onClick={() => props.onReset()}
        >
          {props.resetting ? "Resetting…" : "Reset"}
        </button>
      </Show>
    </li>
  );
}
