import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { review } from "../src/data/lessons";
import { endRoom, enterRoom, openMeetCall, sendBot, sessionBoard } from "../src/data/rooms";
import { me } from "../src/data/account";
import { heard, ok, ORIGIN, pair, refusal, segment, send, webm } from "./helpers";

const CALL = "https://meet.google.com/abc-defg-hij";
const BOT = { authorization: "Bearer test-bot-secret" };

/**
 * The notes bot service, which answers every call with this status. A room
 * opened here gets a RealtimeKit meeting and a join token.
 */
function fakeBot(status = 202) {
  const calls: { method: string; url: string; body: unknown; authorization: string | null }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (String(input).includes("/realtime/kit/")) {
      return Response.json({ success: true, data: { id: "meeting-1", token: "join-token" } });
    }
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    const authorization = new Headers(init?.headers).get("authorization");
    calls.push({ method: init?.method ?? "GET", url: String(input), body, authorization });
    return new Response(null, { status });
  });
  return calls;
}

/** A second later, the bot sends a piece of one person's audio, and Whisper hears these words in it. */
function botSays(lessonId: string, speaker: string, ...words: [string, number, number][]) {
  vi.setSystemTime(Date.now() + 1000);
  vi.spyOn(env.AI, "run").mockResolvedValueOnce(heard(segment(-0.2, ...words)) as never);
  return botPiece(lessonId, speaker, BOT);
}

const botPiece = (lessonId: string, speaker: string, headers: Record<string, string>) =>
  send(`/api/bot/lessons/${lessonId}/pieces?agoMs=0&speaker=${encodeURIComponent(speaker)}`, {
    method: "POST",
    headers,
    raw: { body: webm(1), type: "audio/webm" },
  });

describe("the Meet notes bot", () => {
  it("joins the call, names each speaker, and leaves when the tutor ends the lesson", async () => {
    const { tutor, student } = await pair();
    const calls = fakeBot();
    const { lessonId } = await tutor.run(sendBot, CALL, true);
    expect(calls).toEqual([
      {
        method: "POST",
        url: "https://bot.test/calls",
        body: { lessonId, meetUrl: CALL, origin: ORIGIN },
        authorization: BOT.authorization,
      },
    ]);

    await ok(botSays(lessonId, "TINA  Tútor", ["Hola.", 0, 0.4]));
    await ok(botSays(lessonId, "Sam", ["Hi!", 0, 0.3]));
    await ok(botSays(lessonId, "Rosa Quispe", ["Buenas.", 0, 0.5]));
    const { lines } = await student.run(sessionBoard, lessonId);
    expect(lines.map((line) => [line.text, line.speakerId, line.speakerLabel])).toEqual([
      ["Hola.", tutor.id, "Tina Tutor"],
      ["Hi!", student.id, "Sam Student"],
      ["Buenas.", null, "Rosa Quispe"],
    ]);

    expect(await tutor.run(endRoom, lessonId)).toBe("ready");
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", url: `https://bot.test/calls/${lessonId}` });
    expect((await tutor.run(review, lessonId)).lesson.status).toBe("ready");
    expect((await botPiece(lessonId, "Sam", BOT)).status).toBe(409);
  });

  it("ends the lesson when the bot says it left the call", async () => {
    const { tutor } = await pair();
    fakeBot();
    const { lessonId } = await tutor.run(sendBot, CALL, true);

    expect(await ok(send(`/api/bot/lessons/${lessonId}/left`, { method: "POST", headers: BOT }))).toEqual({
      status: "ready",
    });
    expect((await tutor.run(review, lessonId)).lesson.status).toBe("ready");
  });

  it("refuses a link that is not a Meet call, a piece without the bot's secret, and says when the bot is down", async () => {
    const { tutor } = await pair();
    fakeBot();
    expect(await refusal(tutor.run(sendBot, "https://zoom.us/j/123", true))).toBe(400);
    const { lessonId } = await tutor.run(sendBot, CALL, true);
    expect((await botPiece(lessonId, "Sam", {})).status).toBe(401);
    expect((await botPiece(lessonId, "Sam", { authorization: "Bearer guess" })).status).toBe(401);

    fakeBot(502);
    expect(await refusal(tutor.run(sendBot, CALL, true))).toBe(503);
  });

  it("sends the bot the first time only from the room notice", async () => {
    const { tutor } = await pair();
    const calls = fakeBot();
    expect(await tutor.refused(sendBot, CALL)).toBe(409);
    expect(calls).toEqual([]);
    await tutor.run(sendBot, CALL, true);
    expect((await tutor.run(me))?.seenRoomNotice).toBe(true);
  });

  it("keeps one open call per pair, and brings the partner to the Meet lesson", async () => {
    const { tutor, student } = await pair();
    fakeBot();
    expect(await student.run(openMeetCall)).toBeNull();
    const { lessonId } = await tutor.run(sendBot, CALL, true);
    expect(await student.run(openMeetCall)).toEqual({ lessonId, meetUrl: CALL });
    expect(await student.refused(enterRoom, true)).toBe(409);

    const again = "https://meet.google.com/xyz-abcd-efg";
    expect(await student.run(sendBot, again, true)).toEqual({ lessonId });
    expect(await tutor.run(openMeetCall)).toEqual({ lessonId, meetUrl: again });

    await tutor.run(endRoom, lessonId);
    expect(await student.run(openMeetCall)).toBeNull();
    await student.run(enterRoom, true);
    expect(await tutor.refused(sendBot, CALL, true)).toBe(409);
  });
});
