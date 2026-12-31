import { createMemo, createSignal, For, refresh, Show } from "solid-js";
import { Select } from "@risinghq/ui/solid/select";
import { Input } from "@risinghq/ui/solid/field";
import { ANNOTATION_TYPES, type AnnotationType } from "../shared/notes";
import { cardStage } from "../shared/scheduling";
import type { CardDeck, DeckCard } from "../shared/study";
import { deck as loadDeck, resetCard } from "../data/study";
import { createRead, createTask } from "../lib/data";
import { formatDate, formatDueIn } from "../lib/format";
import { NOTE_TYPES } from "../lib/labels";
import { CardAnswer } from "../components/CardAnswer";
import { Button, LinkButton } from "../ui/Button";
import { Empty } from "../ui/Empty";
import { ErrorText } from "../ui/ErrorText";
import { List, ListDetail, ListItem, ListSummary, ListTitle } from "../ui/List";
import { MarkedLine } from "../ui/MarkedLine";
import { PageHeader } from "../ui/PageHeader";
import { Ready, WhenLoaded } from "../ui/Ready";
import styles from "./DeckPanel.module.css";

/** A deck this short is quicker to look through than to filter. */
const SCANNABLE = 10;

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
            <LinkButton href="/review/anki">Export to Anki</LinkButton>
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
        <Show when={props.deck.cards.length > SCANNABLE}>
          <div class={styles.filters}>
            <Input
              type="search"
              aria-label="Search cards"
              placeholder="Search cards"
              value={query()}
              onValueChange={setQuery}
            />
            <Select
              aria-label="Filter by schedule"
              value={status()}
              onValueChange={(value) => setStatus(value as StatusFilter)}
              options={[
                { value: "all", label: `All cards (${props.deck.counts.total})` },
                { value: "due", label: `Due now (${props.deck.counts.due})` },
                {
                  value: "upcoming",
                  label: `Due later (${props.deck.counts.total - props.deck.counts.due})`,
                },
                { value: "new", label: `New (${props.deck.counts.newCards})` },
                { value: "mature", label: `Known well (${props.deck.counts.mature})` },
              ]}
            />
            <Select
              aria-label="Filter by note type"
              value={typeFilter()}
              onValueChange={(value) => setTypeFilter(value as AnnotationType | "all")}
              options={[
                { value: "all", label: "All types" },
                ...ANNOTATION_TYPES.map((value) => ({ value, label: NOTE_TYPES[value].label })),
              ]}
            />
          </div>
        </Show>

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
    <ListItem>
      <details>
        <ListSummary>
          <ListTitle>
            <MarkedLine text={props.card.line.text} start={note().charStart} end={note().charEnd} />
          </ListTitle>
          <ListDetail>
            {type().label} ·{" "}
            {props.card.dueAt <= props.now ? "Due now" : `Due ${formatDueIn(props.card.dueAt, props.now)}`}
          </ListDetail>
        </ListSummary>
        <div class={["stack-sm", styles.back]}>
          <CardAnswer type={note().type} answer={note()} />
          <div class="row wrap">
            <a class="line-link small-print" href={`/lessons/${props.card.lesson.id}`}>
              From {props.card.lesson.title || formatDate(props.card.lesson.startedAt)}
            </a>
            <Show when={props.card.lastReviewedAt !== null}>
              <Button
                variant="quiet"
                size="small"
                class="push-end"
                disabled={props.resetting}
                onClick={() => props.onReset()}
              >
                {props.resetting ? "Starting over…" : "Start this card over"}
              </Button>
            </Show>
          </div>
        </div>
      </details>
    </ListItem>
  );
}
