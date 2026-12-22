import { For, Show } from "solid-js";
import {
  ANNOTATION_TYPES,
  type LessonTrend,
  type RecurringTerm,
  type Trends as TrendsData,
} from "@verbatim/contract";
import { trends as loadTrends } from "../data/lessons";
import { createRead } from "../lib/data";
import { count, formatDate } from "../lib/format";
import { NOTE_TYPES } from "../lib/labels";
import { Badge, Empty, PageHeader, Ready } from "../ui";

export default function TrendsPage() {
  const trends = createRead(loadTrends);
  // Someone without a partner has no trends at all.
  const compared = () => {
    const data = trends();
    return data && data.totals.lessonCount > 0 ? data : null;
  };

  return (
    <>
      <PageHeader title="Trends" />
      <Ready>
        <Show
          when={compared()}
          fallback={
            <Empty title="Nothing to compare yet">
              <p class="muted">Trends appear after the first lesson with a transcript.</p>
            </Empty>
          }
        >
          {(data) => <Comparison data={data()} />}
        </Show>
      </Ready>
    </>
  );
}

function Comparison(props: { data: TrendsData }) {
  const tableHeading = () =>
    props.data.viewerRole === "tutor"
      ? `${props.data.student?.name ?? "Your student"}, lesson by lesson`
      : "Lesson by lesson";
  return (
    <div class="stack-lg">
      <dl class="stats">
        <Stat label="Lessons" value={props.data.totals.lessonCount} />
        <Stat label="Words spoken" value={props.data.totals.totalWords} />
        <Stat label="Notes" value={props.data.totals.annotationCount} />
        <Stat label="Fillers" value={props.data.totals.fillerCount} />
      </dl>
      <LessonTable lessons={props.data.lessons} heading={tableHeading()} />
      <Recurring terms={props.data.recurring} />
    </div>
  );
}

function Stat(props: { label: string; value: number }) {
  return (
    <div class="stat">
      <dt>{props.label}</dt>
      <dd>{props.value.toLocaleString()}</dd>
    </div>
  );
}

function LessonTable(props: { lessons: LessonTrend[]; heading: string }) {
  const types = () =>
    ANNOTATION_TYPES.filter((type) => props.lessons.some((lesson) => lesson.annotationsByType[type]));
  return (
    <section class="stack-sm">
      <h2>{props.heading}</h2>
      <div class="table-scroll">
        <table class="table">
          <thead>
            <tr>
              <th scope="col">Lesson</th>
              <th scope="col" class="num">
                Words
              </th>
              <th scope="col" class="num">
                In English
              </th>
              <th scope="col" class="num">
                Words/min
              </th>
              <th scope="col" class="num">
                Fillers/100 words
              </th>
              <For each={types()}>
                {(type) => (
                  <th scope="col" class="num">
                    {NOTE_TYPES[type].label}
                  </th>
                )}
              </For>
            </tr>
          </thead>
          <tbody>
            <For each={props.lessons}>
              {(lesson) => (
                <tr>
                  <th scope="row">
                    <a href={`/lessons/${lesson.id}`}>{formatDate(lesson.startedAt)}</a>
                  </th>
                  <td class="num">{lesson.studentWords.toLocaleString()}</td>
                  <td class="num">
                    {lesson.studentEnglishShare === null
                      ? "–"
                      : `${Math.round(lesson.studentEnglishShare * 100)}%`}
                  </td>
                  <td class="num">
                    {lesson.wordsPerMinute === null ? "–" : Math.round(lesson.wordsPerMinute)}
                  </td>
                  <td class="num">
                    {lesson.fillerPer100Words === null ? "–" : lesson.fillerPer100Words.toFixed(1)}
                  </td>
                  <For each={types()}>
                    {(type) => <td class="num">{lesson.annotationsByType[type] ?? 0}</td>}
                  </For>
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
        fallback={<p class="muted">No word has been noted in more than one lesson yet.</p>}
      >
        <ul class="list">
          <For each={props.terms}>{(term) => <Term term={term} />}</For>
        </ul>
      </Show>
    </section>
  );
}

function Term(props: { term: RecurringTerm }) {
  return (
    <li class="list-row align-start">
      <details class="list-main">
        <summary>
          <strong>{props.term.term}</strong>{" "}
          <span class="muted">
            {count(props.term.count, "note")} in {count(props.term.lessonCount, "lesson")}, last{" "}
            {formatDate(props.term.lastSeenAt)}
          </span>
        </summary>
        <ul class="stack-sm occurrences">
          <For each={props.term.occurrences}>
            {(occurrence) => (
              <li>
                <a href={`/lessons/${occurrence.lessonId}`}>{formatDate(occurrence.lessonStartedAt)}</a>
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
      <span class="row wrap">
        <For each={props.term.types}>
          {(type) => <Badge tone={NOTE_TYPES[type].tone}>{NOTE_TYPES[type].label}</Badge>}
        </For>
      </span>
    </li>
  );
}
