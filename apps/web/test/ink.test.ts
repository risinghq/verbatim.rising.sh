import { describe, expect, it } from "vitest";
import { MAX_INK_POINTS, type InkPoint } from "@verbatim/contract";
import { addStroke, removeStroke } from "../src/data/ink";
import { review } from "../src/data/lessons";
import { pair, recordedLesson, signUp } from "./helpers";

describe("ink", () => {
  it("anchors a mark to a word, and only its author erases it", async () => {
    const { tutor, student } = await pair();
    const { lessonId, lineIds } = await recordedLesson(tutor, student);
    const mark = { lineId: lineIds[1]!, charStart: 14, charEnd: 21, type: "pronunciation" as const };
    const points: InkPoint[] = [
      [0.123, 1.004, 0.5],
      [2.5, 1.1, 1.7],
    ];
    const refused = (input: Partial<Parameters<typeof addStroke>[1]>) =>
      tutor.refused(addStroke, lessonId, { ...mark, points, ...input });

    expect(await refused({ charStart: 30, charEnd: 400 })).toBe(400);
    expect(await refused({ points: [] })).toBe(400);
    expect(await refused({ points: [[0, 99, 0.5]] })).toBe(400);
    expect(await refused({ points: Array.from({ length: MAX_INK_POINTS + 1 }, () => points[0]!) })).toBe(400);
    expect(await refused({ lineId: "missing" })).toBe(404);
    expect(await (await signUp()).refused(addStroke, lessonId, { ...mark, points })).toBe(403);

    const saved = await tutor.run(addStroke, lessonId, { ...mark, points });
    expect(saved.points).toEqual([
      [0.12, 1, 0.5],
      [2.5, 1.1, 1],
    ]);

    expect((await student.run(review, lessonId)).ink).toEqual([{ ...saved, isOwn: false }]);
    expect(await student.refused(removeStroke, saved.id)).toBe(403);

    await tutor.run(removeStroke, saved.id);
    expect((await tutor.run(review, lessonId)).ink).toEqual([]);
  });
});
