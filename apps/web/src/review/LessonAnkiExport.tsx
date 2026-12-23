import { deck } from "../data/study";
import { createTask } from "../lib/data";
import { downloadBlob } from "../lib/download";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";

async function buildLessonDeck(lessonId: string) {
  const [{ cards }, { buildAnkiApkg }] = await Promise.all([deck(lessonId), import("../anki/apkg")]);
  return buildAnkiApkg(cards, { groupByLesson: true, includeAudio: true });
}

export function LessonAnkiExport(props: { lessonId: string; title: string | null }) {
  const task = createTask();
  const fileName = () => {
    const slug = (props.title ?? props.lessonId.slice(0, 8))
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, "-")
      .replaceAll(/^-|-$/gu, "");
    return `verbatim-${slug || "lesson"}.apkg`;
  };

  return (
    <div class="stack-sm">
      <div class="row wrap">
        <Button
          variant="quiet"
          size="small"
          disabled={task.busy()}
          onClick={() =>
            void task.run(
              () => buildLessonDeck(props.lessonId),
              ({ blob }) => downloadBlob(blob, fileName()),
            )
          }
        >
          {task.busy() ? "Building .apkg…" : "Export to Anki"}
        </Button>
      </div>
      <ErrorText>{task.error()}</ErrorText>
    </div>
  );
}
