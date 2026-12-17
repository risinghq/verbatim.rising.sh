import { describe, expect, it } from "vitest";
import { acceptInvite, createInvite, me, previewInvite, setConsent, setRole } from "../src/data/account";
import {
  addAgendaItem,
  lessons,
  planLesson,
  removeAgendaItem,
  removePlan,
  renameLesson,
  review,
  search,
} from "../src/data/lessons";
import { addNote } from "../src/data/study";
import { audioBytes, pair, recordedLesson, send, signUp } from "./helpers";

describe("pairing", () => {
  it("pairs one tutor with one student through a single-use invite", async () => {
    const tutor = await signUp("Tina Tutor");
    const student = await signUp("Sam Student");
    const otherTutor = await signUp("Tom Tutor");

    expect(await tutor.refused(createInvite)).toBe(400);
    await tutor.run(setRole, "tutor");
    expect(await tutor.refused(setRole, "student")).toBe(409);
    await student.run(setRole, "student");
    await otherTutor.run(setRole, "tutor");

    const { code } = await tutor.run(createInvite);
    expect(await tutor.refused(acceptInvite, code)).toBe(400);
    expect(await otherTutor.refused(acceptInvite, code)).toBe(400);
    expect(await student.refused(acceptInvite, "nope")).toBe(400);
    await student.run(acceptInvite, code);

    expect((await student.run(me))?.partner).toEqual({
      id: tutor.id,
      name: "Tina Tutor",
      role: "tutor",
      picture: null,
      recordingConsent: null,
    });
    expect(await student.refused(createInvite)).toBe(409);

    await student.run(setConsent, "no");
    expect((await tutor.run(me))?.partner?.recordingConsent).toBe("no");
  });

  it("lets a person without a role accept an invite link and take the open side", async () => {
    const student = await signUp("Sara Student");
    const newcomer = await signUp("Nico Newcomer");
    await student.run(setRole, "student");
    const { code } = await student.run(createInvite);

    expect(await student.refused(previewInvite, code)).toBe(400);
    expect(await newcomer.run(previewInvite, code.toLowerCase())).toEqual({
      inviter: { name: "Sara Student", role: "student" },
      role: "tutor",
    });
    await newcomer.run(acceptInvite, code);

    expect(await newcomer.run(me)).toMatchObject({
      role: "tutor",
      partner: { id: student.id, role: "student" },
    });
    expect(await newcomer.refused(previewInvite, code)).toBe(409);
  });
});

describe("lesson recording", () => {
  it("keeps a lesson and its recording to its two members", async () => {
    const { tutor, student } = await pair();
    const { lessonId } = await recordedLesson(tutor, student);
    const audio = `/api/lessons/${lessonId}/audio`;
    const stranger = await signUp("Stan Stranger");
    expect(await stranger.refused(review, lessonId)).toBe(403);
    expect((await stranger.send(audio)).status).toBe(403);
    expect(await tutor.refused(review, "missing")).toBe(404);
    expect((await send(audio)).status).toBe(401);
  });

  it("serves the recording with ranges and revalidation", async () => {
    const { tutor, student } = await pair();
    const { lessonId } = await recordedLesson(tutor, student);
    const path = `/api/lessons/${lessonId}/audio`;

    const whole = await student.send(path);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("Content-Type")).toBe("audio/webm");
    expect(whole.headers.get("Cache-Control")).toBe("private, no-cache");
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(audioBytes(4096));

    const part = await student.send(path, { headers: { Range: "bytes=100-199" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("Content-Range")).toBe("bytes 100-199/4096");
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(audioBytes(4096).slice(100, 200));

    const etag = whole.headers.get("ETag")!;
    expect((await student.send(path, { headers: { "If-None-Match": etag } })).status).toBe(304);
    expect((await student.run(review, lessonId)).audio).toEqual({ url: path, durationMs: 6000, offsetMs: 0 });
  });
});

describe("lesson plans", () => {
  it("lets both people fill an agenda", async () => {
    const { tutor, student } = await pair();
    const { id } = await student.run(planLesson, "  Countries  ");
    await student.run(addAgendaItem, id, { kind: "topic", text: "Where I want to travel" });
    const { id: readingId } = await tutor.run(addAgendaItem, id, {
      kind: "reading",
      text: "Peru",
      body: "Peru is a country in South America.",
    });
    expect(await tutor.refused(addAgendaItem, id, { kind: "reading", text: "Chile" })).toBe(400);
    expect(await student.refused(removeAgendaItem, readingId)).toBe(403);

    const [planned] = await tutor.run(lessons);
    expect(planned).toMatchObject({
      id,
      status: "planned",
      title: "Countries",
      agenda: ["Where I want to travel", "Peru"],
    });
    const { agenda } = await student.run(review, id);
    expect(agenda.map((item) => [item.kind, item.text, item.body, item.isOwn])).toEqual([
      ["topic", "Where I want to travel", null, true],
      ["reading", "Peru", "Peru is a country in South America.", false],
    ]);
  });

  it("deletes a plan that will not happen", async () => {
    const { tutor, student } = await pair();
    const { id } = await tutor.run(planLesson, null);
    await tutor.run(renameLesson, id, "Job interviews");
    await tutor.run(removePlan, id);
    expect(await student.run(lessons)).toEqual([]);
  });
});

describe("lesson search", () => {
  it("finds what was said, the notes and the agendas in the pair's own lessons", async () => {
    const { tutor, student } = await pair();
    const { lessonId, lineIds } = await recordedLesson(tutor, student);
    await tutor.run(addNote, lessonId, {
      lineId: lineIds[1]!,
      type: "word-choice",
      note: "Name the place.",
      correction: "I went to the city library_100% yesterday.",
    });
    await tutor.run(addAgendaItem, lessonId, { kind: "topic", text: "The library in Lima" });
    const others = await pair();
    await recordedLesson(others.tutor, others.student);

    const hits = await student.run(search, "LIBRARY");
    expect(hits.map((hit) => [hit.kind, hit.lessonId, hit.lineId, hit.text]).toSorted()).toEqual(
      [
        ["agenda", lessonId, null, "The library in Lima"],
        ["line", lessonId, lineIds[1], "I went to the library yesterday."],
        ["note", lessonId, lineIds[1], "I went to the city library_100% yesterday."],
      ].toSorted(),
    );
    // % and _ match themselves, not any text.
    expect(await student.run(search, "y_y")).toEqual([]);
    expect(await student.run(search, "0% y")).toHaveLength(1);
    expect(await student.run(search, "%%")).toEqual([]);
    expect(await student.refused(search, "a")).toBe(400);
  });
});
