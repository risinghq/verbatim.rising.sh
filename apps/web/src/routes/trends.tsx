import { For, Show } from "solid-js";
import type { LessonTrend, RecurringTerm } from "../shared/trends";
import { trends as loadTrends } from "../data/lessons";
import { createRead } from "../lib/data";
import { count, formatDate, formatDay } from "../lib/format";
import { NOTE_TYPES } from "../lib/labels";
import { Badge } from "../ui/Badge";
import { Empty } from "../ui/Empty";
import { List, ListAction, ListDetail, ListRow, ListSummary, ListTitle } from "../ui/List";
import { PageHeader } from "../ui/PageHeader";
import { Ready } from "../ui/Ready";
import styles from "./trends.module.css";

export default function TrendsPage() {
  const trends = createRead(loadTrends);
  // Someone without a partner has no trends at all, and a lesson the student is silent in has none to show.
  const spoken = () => trends()?.lessons.filter((lesson) => lesson.studentWords > 0) ?? [];

  return (
    <>
      <PageHeader title="Trends" />
      <Ready>
        <Show
          when={spoken().length > 0}
          fallback={
            <Empty title="Nothing to compare yet">
              <p class="muted">Trends appear after the first lesson with a transcript.</p>
            </Empty>
          }
        >
          <div class="stack-lg">
            <LessonTable lessons={spoken()} />
            <Recurring terms={trends()?.recurring ?? []} />
          </div>
        </Show>
      </Ready>
    </>
  );
}

function LessonTable(props: { lessons: LessonTrend[] }) {
  return (
    <section class="stack-sm">
      <h2>Lesson by lesson</h2>
      <p class="muted">English, pace and fillers count only what the student says.</p>
      <div class={styles.scroll}>
        <table class={styles.table}>
          <thead>
            <tr>
              <th scope="col">Lesson</th>
              <th scope="col" class={styles.num}>
                In English
              </th>
              <th scope="col" class={styles.num}>
                Words/min
              </th>
              <th scope="col" class={styles.num}>
                Fillers/100
              </th>
              <th scope="col" class={styles.num}>
                Notes
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={props.lessons}>
              {(lesson) => (
                <tr>
                  <th scope="row">
                    <a class="line-link" href={`/lessons/${lesson.id}`} title={formatDate(lesson.startedAt)}>
                      {formatDay(lesson.startedAt)}
                    </a>
                  </th>
                  <td class={styles.num}>
                    {lesson.studentEnglishShare === null
                      ? "–"
                      : `${Math.round(lesson.studentEnglishShare * 100)}%`}
                  </td>
                  <td class={styles.num}>
                    {lesson.studentWordsPerMinute === null ? "–" : Math.round(lesson.studentWordsPerMinute)}
                  </td>
                  <td class={styles.num}>
                    {lesson.studentFillersPer100Words === null
                      ? "–"
                      : lesson.studentFillersPer100Words.toFixed(1)}
                  </td>
                  <td class={styles.num}>{lesson.annotationCount}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Recurring(props: { terms: RecurringTerm[] }) {
  return (
    <section class="stack-sm">
      <h2>Comes up again</h2>
      <Show
        when={props.terms.length > 0}
        fallback={<p class="muted">No word has been noted more than once yet.</p>}
      >
        <List>
          <For each={props.terms}>{(term) => <Term term={term} />}</For>
        </List>
      </Show>
    </section>
  );
}

function Term(props: { term: RecurringTerm }) {
  return (
    <ListRow align="start" class={styles.term}>
      <details class={styles.places}>
        <ListSummary>
          <ListTitle>{props.term.term}</ListTitle>
          <ListDetail>
            {count(props.term.count, "note")} in {count(props.term.lessonCount, "lesson")}, last{" "}
            {formatDate(props.term.lastSeenAt)}
          </ListDetail>
        </ListSummary>
        <ul class={["stack-sm", styles.occurrences]}>
          <For each={props.term.occurrences}>
            {(occurrence) => (
              <li>
                <a class="line-link" href={`/lessons/${occurrence.lessonId}`}>
                  {formatDate(occurrence.lessonStartedAt)}
                </a>
                <Show when={occurrence.lineText}>
                  <q class="muted"> {occurrence.lineText}</q>
                </Show>
                <Show when={occurrence.note}>
                  <p>{occurrence.note}</p>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </details>
      <ListAction class={styles.types}>
        <For each={props.term.types}>
          {(type) => <Badge tone={NOTE_TYPES[type].tone}>{NOTE_TYPES[type].label}</Badge>}
        </For>
      </ListAction>
    </ListRow>
  );
}
