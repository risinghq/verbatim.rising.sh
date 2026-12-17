import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { AccountExport } from "@verbatim/contract";
import { acceptInvite, createInvite, deleteAccount, leavePartner, me, rename } from "../src/data/account";
import { addAgendaItem, planLesson, review } from "../src/data/lessons";
import { addNote, editNote, grade, queue } from "../src/data/study";
import { connect } from "../src/server/db/client";
import { findOrCreateUser } from "../src/server/users";
import { audioBytes, ok, pair, recordedLesson, type Client } from "./helpers";

/** A recorded lesson with a tutor's note, which gives the student a card. */
async function notedLesson(tutor: Client, student: Client) {
  const { lessonId, lineIds } = await recordedLesson(tutor, student);
  const { id: noteId } = await tutor.run(addNote, lessonId, {
    lineId: lineIds[1]!,
    type: "pronunciation",
    note: "Stress the first syllable of library.",
  });
  const cardId = (await student.run(queue))!.due[0]!.id;
  return { lessonId, lineIds, noteId, cardId };
}

const upload = (client: Client, path: string) =>
  ok<{ id: string }>(
    client.send(path, { method: "POST", raw: { body: audioBytes(512), type: "audio/webm;codecs=opus" } }),
  );

const lessonRow = (id: string) =>
  env.DB.prepare("SELECT audio_key FROM lessons WHERE id = ?").bind(id).first<{ audio_key: string }>();

describe("leaving a partner", () => {
  it("freezes past lessons for both, deletes the plans and frees both to pair again", async () => {
    const { tutor, student } = await pair();
    const { lessonId, lineIds, noteId, cardId } = await notedLesson(tutor, student);
    const { id: planId } = await tutor.run(planLesson, null);
    const { id: itemId } = await tutor.run(addAgendaItem, planId, { kind: "topic", text: "Holidays" });
    const { id: takeId } = await upload(student, `/api/agenda/${itemId}/takes?durationMs=3000`);

    await student.run(leavePartner);
    expect(await student.refused(leavePartner)).toBe(400);

    expect(await tutor.run(me)).toMatchObject({
      partner: null,
      recordingConsent: null,
      hasLessons: true,
      role: "tutor",
    });

    const frozen = await tutor.run(review, lessonId);
    expect(frozen.lesson.readOnly).toBe(true);
    expect(frozen.annotations).toEqual([expect.objectContaining({ id: noteId, isOwn: false })]);
    expect(await tutor.refused(editNote, noteId, { note: "changed" })).toBe(403);
    expect(await tutor.refused(addNote, lessonId, { lineId: lineIds[0]!, type: "filler", note: "x" })).toBe(
      403,
    );
    expect(await tutor.refused(addAgendaItem, lessonId, { kind: "topic", text: "x" })).toBe(403);
    await student.run(grade, cardId, 4);

    expect(await tutor.refused(review, planId)).toBe(404);
    expect(await env.AUDIO.get(`practice/${takeId}`)).toBeNull();

    // A new pairing does not reopen the old lesson.
    const { code } = await tutor.run(createInvite);
    await student.run(acceptInvite, code);
    expect((await student.run(me))?.partner?.id).toBe(tutor.id);
    expect((await tutor.run(review, lessonId)).lesson.readOnly).toBe(false);
  });
});

describe("deleting an account", () => {
  it("removes the person's own study, leaves shared lessons to the partner, and frees the email", async () => {
    const { tutor, student } = await pair();
    const { lessonId, cardId } = await notedLesson(tutor, student);
    const { id: retryId } = await upload(student, `/api/cards/${cardId}/retries?durationMs=3000`);

    const exported = await student.send("/api/me/export");
    expect(exported.headers.get("Content-Disposition")).toMatch(/^attachment; filename="verbatim-.+\.json"$/);
    const data = (await exported.json()) as AccountExport;
    expect(data.account).toMatchObject({ name: "Sam Student", role: "student" });
    expect(data.lessons).toEqual([
      expect.objectContaining({
        tutorName: "Tina Tutor",
        lines: expect.arrayContaining([
          expect.objectContaining({ text: "I went to the library yesterday." }),
        ]),
        notes: [
          expect.objectContaining({ note: "Stress the first syllable of library.", author: "Tina Tutor" }),
        ],
      }),
    ]);
    expect(data.cards).toHaveLength(1);
    expect(data.takes).toEqual([expect.objectContaining({ kind: "retry", durationMs: 3000 })]);

    expect(await student.refused(deleteAccount, "someone@else.test")).toBe(400);
    await student.run(deleteAccount, `  ${student.id.toUpperCase()}@EXAMPLE.COM `);
    expect(await student.run(me)).toBeNull();

    const left = await tutor.run(review, lessonId);
    expect(left.lesson).toMatchObject({ studentName: "Former student", readOnly: true });
    expect(left.lines).toHaveLength(3);
    expect(left.annotations).toHaveLength(1);
    expect(left.audio).not.toBeNull();
    const tutorExport = await ok<AccountExport>(tutor.send("/api/me/export"));
    const speakers = tutorExport.lessons[0]?.lines.map((line) => line.speaker);
    expect(speakers).toContain("Former student");
    expect(speakers).not.toContain("Sam Student");
    expect((await tutor.run(me))?.partner).toBeNull();
    expect(await env.AUDIO.get(`retries/${retryId}`)).toBeNull();
    const cards = await env.DB.prepare("SELECT count(*) AS n FROM cards WHERE student_id = ?")
      .bind(student.id)
      .first<{ n: number }>();
    expect(cards?.n).toBe(0);

    const fresh = await findOrCreateUser(connect(env), {
      email: `${student.id}@example.com`,
      name: "Sam Again",
      picture: null,
    });
    expect(fresh.id).not.toBe(student.id);

    // The lesson goes once nobody is left to read it.
    const { audio_key: audioKey } = (await lessonRow(lessonId))!;
    await tutor.run(deleteAccount, `${tutor.id}@example.com`);
    expect(await lessonRow(lessonId)).toBeNull();
    expect(await env.AUDIO.get(audioKey)).toBeNull();
  });
});

describe("profile", () => {
  it("renames the person within the name limit", async () => {
    const { student } = await pair();
    expect(await student.refused(rename, "   ")).toBe(400);
    expect(await student.refused(rename, "x".repeat(81))).toBe(400);
    await student.run(rename, "  Sam S.  ");
    expect((await student.run(me))?.name).toBe("Sam S.");
  });

  it("counts the student's due cards until they are graded", async () => {
    const { tutor, student } = await pair();
    const { cardId } = await notedLesson(tutor, student);
    expect((await student.run(me))?.dueCards).toBe(1);
    expect((await tutor.run(me))?.dueCards).toBe(0);

    await student.run(grade, cardId, 4);
    expect((await student.run(me))?.dueCards).toBe(0);
  });
});
