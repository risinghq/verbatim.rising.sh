import { createMemo, createSignal, For, refresh, Show } from "solid-js";
import { ANNOTATION_TYPES, type AnnotationType } from "../shared/notes";
import { cardStage } from "../shared/scheduling";
import type { CardDeck, DeckCard } from "../shared/study";
import { deck as loadDeck, resetCard } from "../data/study";
import { createRead, createTask } from "../lib/data";
import { formatDate, formatDueIn } from "../lib/format";
import { NOTE_TYPES } from "../lib/labels";
import { SyllableMarks } from "../marks/Syllables";
import { Badge } from "../ui/Badge";
import { Button, LinkButton } from "../ui/Button";
import { Empty } from "../ui/Empty";
import { ErrorText } from "../ui/ErrorText";
import { List, ListMain, ListRow } from "../ui/List";
import { MarkedLine } from "../ui/MarkedLine";
import { PageHeader } from "../ui/PageHeader";
import { Ready, WhenLoaded } from "../ui/Ready";
import styles from "./DeckPanel.module.css";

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

/** Every card, to look one up or put it back in today's queue. */
export function DeckPage(props: { title: string; back?: { href: string; label: string } }) {
  const deck = createRead(() => loadDeck());
  return (
    <>
      <PageHeader title={props.title} back={props.back}>
        <WhenLoaded>
          <Show when={deck().cards.length > 0}>
            <LinkButton size="small" href="/review/anki">
              Export to Anki
            </LinkButton>
          </Show>
        </WhenLoaded>
      </PageHeader>
      <Ready>
        <DeckPanel deck={deck()} onReset={() => refresh(deck)} />
      </Ready>
    </>
  );
}

function DeckPanel(props: { deck: CardDeck; onReset: () => void }) {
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
        <div class={styles.filters}>
          <input
            type="search"
            aria-label="Search cards"
            placeholder="Search cards"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
          <select
            aria-label="Filter by schedule"
            value={status()}
            onChange={(event) => setStatus(event.currentTarget.value as StatusFilter)}
          >
            <option value="all">All cards ({props.deck.counts.total})</option>
            <option value="due">Due now ({props.deck.counts.due})</option>
            <option value="upcoming">Due later ({props.deck.counts.total - props.deck.counts.due})</option>
            <option value="new">New ({props.deck.counts.newCards})</option>
            <option value="mature">Known well ({props.deck.counts.mature})</option>
          </select>
          <select
            aria-label="Filter by note type"
            value={typeFilter()}
            onChange={(event) => setTypeFilter(event.currentTarget.value as AnnotationType | "all")}
          >
            <option value="all">All types</option>
            <For each={ANNOTATION_TYPES}>
              {(type) => <option value={type}>{NOTE_TYPES[type].label}</option>}
            </For>
          </select>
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
          <List>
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
          </List>
        </Show>
      </section>
    </Show>
  );
}

function DeckRow(props: { card: DeckCard; now: number; resetting: boolean; onReset: () => void }) {
  const note = () => props.card.annotation;
  const type = () => NOTE_TYPES[note().type];
  return (
    <ListRow align="start">
      <ListMain>
        <div class="row wrap">
          <Badge tone={type().tone}>{type().label}</Badge>
          <span class="muted small-print">
            {props.card.dueAt <= props.now ? "Due now" : `Due ${formatDueIn(props.card.dueAt, props.now)}`}
          </span>
          <a class="line-link small-print" href={`/lessons/${props.card.lesson.id}`}>
            {props.card.lesson.title || formatDate(props.card.lesson.startedAt)}
          </a>
        </div>
        <p class={styles.line}>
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
      </ListMain>
      <Show when={props.card.lastReviewedAt !== null}>
        <Button
          variant="quiet"
          size="small"
          disabled={props.resetting}
          title="Put this card back in today's queue"
          onClick={() => props.onReset()}
        >
          {props.resetting ? "Resetting…" : "Reset"}
        </Button>
      </Show>
    </ListRow>
  );
}
