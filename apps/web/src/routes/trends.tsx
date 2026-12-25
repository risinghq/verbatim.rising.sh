import { For, Show } from "solid-js";
import type { LessonTrend, RecurringTerm } from "../shared/trends";
import { trends as loadTrends } from "../data/lessons";
import { useAccount } from "../lib/account";
import { createRead } from "../lib/data";
import { count, firstName, formatDate, formatDay } from "../lib/format";
import { NOTE_TYPES } from "../lib/labels";
import { Empty } from "../ui/Empty";
import { List, ListDetail, ListItem, ListSummary, ListTitle } from "../ui/List";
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

/** How the student spoke in each lesson, the newest first. */
function LessonTable(props: { lessons: LessonTrend[] }) {
  const { me } = useAccount();
  return (
    <section class="stack-sm">
      <h2 class="muted">
        {me().role === "tutor" ? `${firstName(me().partner?.name ?? "Your student")}’s` : "Your"} English
      </h2>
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
            <For each={props.lessons.toReversed()}>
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
      <h2 class="muted">Comes up again</h2>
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
    <ListItem>
      <details>
        <ListSummary>
          <ListTitle>{props.term.term}</ListTitle>
          <ListDetail>
            {props.term.types.map((type) => NOTE_TYPES[type].label).join(", ")} ·{" "}
            {count(props.term.count, "note")} in {count(props.term.lessonCount, "lesson")}, last{" "}
            {formatDate(props.term.lastSeenAt)}
          </ListDetail>
        </ListSummary>
        <ul class={["stack", styles.occurrences]}>
          <For each={props.term.occurrences}>
            {(occurrence) => (
              <li>
                <Show when={occurrence.lineText}>
                  <p>{occurrence.lineText}</p>
                </Show>
                <Show when={occurrence.note}>
                  <p class="muted">{occurrence.note}</p>
                </Show>
                <a class="line-link small-print" href={`/lessons/${occurrence.lessonId}`}>
                  {formatDate(occurrence.lessonStartedAt)}
                </a>
              </li>
            )}
          </For>
        </ul>
      </details>
    </ListItem>
  );
}
