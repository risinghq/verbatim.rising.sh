import { createSignal, For, onCleanup, refresh, Show } from "solid-js";
import { useNavigate } from "@solidjs/router";
import type { LessonSummary } from "../shared/lesson";
import { NextStep } from "../components/NextStep";
import { ROOM_POLL_MS, RoomLink } from "../components/RoomLink";
import { lessons as loadLessons, planLesson, search } from "../data/lessons";
import { useAccount } from "../lib/account";
import { createPoll, createRead, createTask, type Read, type Task } from "../lib/data";
import { count, formatDate, formatLength, formatTime } from "../lib/format";
import { isUnderway, LESSON_STATUS, SEARCH_KIND } from "../lib/labels";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Empty } from "../ui/Empty";
import { ErrorText } from "../ui/ErrorText";
import { List, ListDetail, ListLink, ListMain, ListTitle } from "../ui/List";
import { PageHeader } from "../ui/PageHeader";
import { Ready, WhenLoaded } from "../ui/Ready";
import styles from "./index.module.css";

const PROCESSING_POLL_MS = 10_000;
const SEARCH_DELAY_MS = 250;
const MIN_QUERY_LENGTH = 2;

const isPast = (lesson: LessonSummary) => lesson.status !== "planned";

export default function LessonsPage() {
  const { me, reload } = useAccount();
  const navigate = useNavigate();
  const lessons = createRead(loadLessons);
  const planning = createTask();
  createPoll(reload, () => (me().partner ? ROOM_POLL_MS : null));
  const plan = () =>
    void planning.run(
      () => planLesson(null),
      ({ id }) => navigate(`/lessons/${id}`),
    );

  return (
    <>
      <PageHeader title="Lessons">
        <WhenLoaded>
          <Show when={lessons().length > 0 && me().partner}>
            <Button disabled={planning.busy()} onClick={plan}>
              Plan a lesson
            </Button>
          </Show>
          {/* With a plan and no recording yet, the next step below holds this link. */}
          <Show when={me().partner && (lessons().length === 0 || lessons().some(isPast))}>
            <RoomLink second={lessons().length === 0} />
          </Show>
        </WhenLoaded>
      </PageHeader>
      <ErrorText>{planning.error()}</ErrorText>
      <Ready>
        <LessonsBody lessons={lessons} planning={planning} onPlan={plan} />
      </Ready>
    </>
  );
}

function LessonsBody(props: { lessons: Read<LessonSummary[]>; planning: Task; onPlan: () => void }) {
  const [query, setQuery] = createSignal("");
  const wanted = () => query().trim();
  const planned = () =>
    props
      .lessons()
      .filter((lesson) => lesson.status === "planned")
      .toReversed();
  const past = () => props.lessons().filter(isPast);
  createPoll(
    () => refresh(props.lessons),
    () => (props.lessons().some((lesson) => isUnderway(lesson.status)) ? PROCESSING_POLL_MS : null),
  );

  return (
    <>
      <NextStep
        hasPlan={planned().length > 0}
        hasRecording={past().length > 0}
        planning={props.planning.busy()}
        onPlan={props.onPlan}
      />
      {/* With no lessons the next step above is the whole page: nothing to search or list. */}
      <Show when={props.lessons().length > 0}>
        <input
          data-slot="input"
          type="search"
          placeholder="Search what was said, notes and plans"
          aria-label="Search lessons"
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        <Show
          when={wanted().length >= MIN_QUERY_LENGTH && wanted()}
          keyed
          fallback={
            <div class="stack-lg">
              <Show when={planned().length > 0}>
                <section class="stack-sm">
                  <h2 class="muted">Up next</h2>
                  <Show when={planned().length > 1}>
                    <p class="muted">Your next lesson records into the first plan.</p>
                  </Show>
                  <LessonList lessons={planned()} />
                </section>
              </Show>
              <Show when={past().length > 0}>
                <section class="stack-sm">
                  <Show when={planned().length > 0}>
                    <h2 class="muted">Past lessons</h2>
                  </Show>
                  <LessonList lessons={past()} />
                </section>
              </Show>
            </div>
          }
        >
          {(text) => (
            <Ready>
              <SearchResults query={text} />
            </Ready>
          )}
        </Show>
      </Show>
    </>
  );
}

function LessonList(props: { lessons: LessonSummary[] }) {
  return (
    <List>
      <For each={props.lessons} keyed={(lesson) => lesson.id}>
        {(lesson) => <LessonRow lesson={lesson()} />}
      </For>
    </List>
  );
}

function LessonRow(props: { lesson: LessonSummary }) {
  const planned = () => props.lesson.status === "planned";
  const date = () => formatDate(props.lesson.startedAt);
  const details = () => {
    const { title, startedAt, audioDurationMs, annotationCount, agenda } = props.lesson;
    if (planned()) return agenda.length > 0 ? null : "Nothing on it yet";
    const when = `${title ? `${date()} · ` : ""}${formatTime(startedAt)}`;
    const length = formatLength(audioDurationMs);
    const notes = annotationCount > 0 && count(annotationCount, "note");
    return [when, length, notes].filter(Boolean).join(" · ");
  };
  // The headings already tell plans from past lessons, so only an unfinished lesson says how it stands.
  const unfinished = () => !planned() && props.lesson.status !== "ready";
  return (
    <ListLink href={`/lessons/${props.lesson.id}`}>
      <ListMain>
        <ListTitle>{props.lesson.title ?? (planned() ? "Next lesson" : date())}</ListTitle>
        <Show when={details()}>{(text) => <ListDetail>{text()}</ListDetail>}</Show>
        <Show when={props.lesson.agenda.length > 0}>
          <ListDetail class={styles.agenda}>{props.lesson.agenda.join(" · ")}</ListDetail>
        </Show>
      </ListMain>
      <Show when={unfinished()}>
        <Badge tone={LESSON_STATUS[props.lesson.status].tone}>
          {LESSON_STATUS[props.lesson.status].label}
        </Badge>
      </Show>
    </ListLink>
  );
}

/** Made anew for each query; one that is typed over within the delay is never sent. */
function SearchResults(props: { query: string }) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hits = createRead(async () => {
    const { query } = props;
    await new Promise((resolve) => {
      timer = setTimeout(resolve, SEARCH_DELAY_MS);
    });
    return search(query);
  });
  onCleanup(() => clearTimeout(timer));

  return (
    <Show when={hits().length > 0} fallback={<Empty title={`Nothing matches “${props.query}”`} />}>
      <List>
        <For each={hits()}>
          {(hit) => (
            <ListLink href={`/lessons/${hit.lessonId}${hit.lineId ? `?line=${hit.lineId}` : ""}`}>
              <ListMain>
                <ListTitle>{hit.text}</ListTitle>
                <ListDetail>
                  {hit.lessonTitle ? `${hit.lessonTitle} · ` : ""}
                  {formatDate(hit.lessonStartedAt)}
                </ListDetail>
              </ListMain>
              <Badge tone={SEARCH_KIND[hit.kind].tone}>{SEARCH_KIND[hit.kind].label}</Badge>
            </ListLink>
          )}
        </For>
      </List>
    </Show>
  );
}
