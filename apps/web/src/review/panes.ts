import { type Accessor, createMemo, createSignal, flush } from "solid-js";
import type { Review } from "@verbatim/contract";
import { counted } from "../lib/format";
import { createMedia } from "../lib/media";

/** Up to this width app.css no longer places the side pane beside the transcript. */
const ONE_PANE = "(max-width: 64rem)";

export type Tab = "transcript" | "notes" | "answers" | "reading";

/** The side pane's tabs. Answers and Reading show only in a lesson that has them. */
function tabsOf(
  { annotations, agenda, turns, segments }: Review,
  tagging: boolean,
): { id: Tab; label: string }[] {
  const answers = turns.length + segments.length;
  const readings = agenda.filter((item) => item.kind === "reading").length;
  return [
    { id: "notes", label: counted("Notes", annotations.length) },
    ...(answers > 0 || tagging ? [{ id: "answers" as const, label: counted("Answers", answers) }] : []),
    ...(readings > 0 ? [{ id: "reading" as const, label: counted("Reading", readings) }] : []),
  ];
}

/**
 * Which pane of the lesson page shows. A narrow screen shows one at a time, so
 * the transcript is a tab there. A wide one always shows the transcript.
 */
export function createPanes(source: {
  review: Accessor<Review>;
  tagging: Accessor<boolean>;
  linkedLine: Accessor<string | null>;
}) {
  const onePane = createMedia(ONE_PANE);
  const tabs = createMemo(() => [
    ...(onePane() ? [{ id: "transcript" as const, label: "Transcript" }] : []),
    ...tabsOf(source.review(), source.tagging()),
  ]);
  // A lesson held around questions opens on them; a link to one line opens on the transcript.
  const opensOn = createMemo((): Tab =>
    source.review().turns.length > 0 && source.linkedLine() === null ? "answers" : "transcript",
  );
  const [chosen, setChosen] = createSignal<Tab>(() => opensOn());
  // The notes stand in for a tab that is not there, such as Answers once the last one is removed.
  const tab = (): Tab => (tabs().some((item) => item.id === chosen()) ? chosen() : "notes");

  let panes!: HTMLDivElement;
  let transcriptScroll: number | null = null;

  /** Shows a tab. On a narrow screen the transcript comes back at the reader's place. */
  const show = (next: Tab) => {
    if (next === tab()) return;
    if (onePane() && tab() === "transcript") transcriptScroll = window.scrollY;
    setChosen(next);
    // The new pane must be laid out before the page can scroll to it.
    flush();
    if (!onePane()) return;
    panes
      .querySelector('[role="tab"][aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (next === "transcript" && transcriptScroll !== null) window.scrollTo(0, transcriptScroll);
    else panes.scrollIntoView({ block: "start" });
  };

  return {
    tabs,
    tab,
    show,
    attach: (element: HTMLDivElement) => {
      panes = element;
    },
    transcriptHidden: () => onePane() && tab() !== "transcript",
    /** Brings the current line into view when another tab hides the transcript. */
    revealLine: () => {
      if (!onePane() || tab() === "transcript") return;
      show("transcript");
      panes.querySelector(".line[data-current]")?.scrollIntoView({ block: "center" });
    },
  };
}
