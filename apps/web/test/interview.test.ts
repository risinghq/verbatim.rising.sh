import { describe, expect, it } from "vitest";
import {
  addQuestion,
  addSegment,
  editQuestion,
  questions,
  removeQuestion,
  removeSegment,
  saveRubric,
} from "../src/data/interview";
import { review } from "../src/data/lessons";
import { pair, recordedLesson } from "./helpers";

describe("interview practice", () => {
  it("lets the tutor tag a question on a span of lines and rate the answer", async () => {
    const { tutor, student } = await pair();
    const { lessonId, lineIds } = await recordedLesson(tutor, student);
    const [first, second, third] = lineIds as [string, string, string];
    const question: Parameters<typeof addQuestion>[0] = {
      topic: "behavioral",
      difficulty: "easy",
      prompt: "  Tell me about your week. ",
      tags: ["Warm-up"],
    };

    expect(await student.refused(addQuestion, question)).toBe(403);
    const { id: questionId } = await tutor.run(addQuestion, question);
    expect(await student.run(questions)).toEqual([
      expect.objectContaining({ id: questionId, prompt: "Tell me about your week.", usageCount: 0 }),
    ]);

    const span = { questionId, startLineId: first, endLineId: second };
    expect(await student.refused(addSegment, lessonId, span)).toBe(403);
    const { id: segmentId } = await tutor.run(addSegment, lessonId, span);
    const overlapping = { questionId, startLineId: second, endLineId: third };
    expect(await tutor.refused(addSegment, lessonId, overlapping)).toBe(400);

    expect(await tutor.refused(saveRubric, segmentId, {})).toBe(400);
    await tutor.run(saveRubric, segmentId, {
      structure: { rating: "strong" },
      vocabulary: { rating: "developing", note: " Vary the verbs. " },
    });

    expect((await student.run(review, lessonId)).segments).toEqual([
      expect.objectContaining({
        id: segmentId,
        startOrder: 0,
        endOrder: 1,
        rubric: expect.objectContaining({
          structure: { rating: "strong" },
          vocabulary: { rating: "developing", note: "Vary the verbs." },
          authorName: "Tina Tutor",
        }),
      }),
    ]);

    // A question a segment cites stays until the segment is untagged.
    expect(await tutor.refused(removeQuestion, questionId)).toBe(400);
    await tutor.run(removeSegment, segmentId);
    await tutor.run(removeQuestion, questionId);
    expect(await tutor.run(questions)).toEqual([]);
  });

  it("lets only a question's author change it", async () => {
    const { tutor: author } = await pair();
    const { tutor: colleague } = await pair();
    const { id: questionId } = await author.run(addQuestion, {
      topic: "behavioral",
      difficulty: "easy",
      prompt: "Tell me about your week.",
    });

    expect(await colleague.refused(editQuestion, questionId, { prompt: "Mine now" })).toBe(403);
    expect(await colleague.refused(removeQuestion, questionId)).toBe(403);
    expect(await colleague.run(questions)).toEqual([
      expect.objectContaining({ prompt: "Tell me about your week.", mine: false }),
    ]);

    await author.run(editQuestion, questionId, { prompt: "Tell me about your job." });
    expect(await author.run(questions)).toEqual([
      expect.objectContaining({ prompt: "Tell me about your job.", mine: true }),
    ]);
  });
});
