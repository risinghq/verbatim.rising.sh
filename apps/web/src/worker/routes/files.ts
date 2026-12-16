import { z } from "zod";
import { exportAccount } from "../account";
import { checkModelTake, MAX_MODEL_BYTES, saveModelTake, serveModelTake } from "../annotations";
import { connect } from "../db/client";
import { parseQuery, route } from "../http";
import { serveLessonAudio } from "../lessons";
import { checkPractice, MAX_PRACTICE_BYTES, savePractice, servePractice } from "../practice";
import { checkRetry, MAX_RETRY_BYTES, saveRetry, serveRetry } from "../retries";
import { serveRunWords } from "../scoring";
import { requireSession } from "../session";
import { declaredSize } from "../storage";

const take = z.object({ durationMs: z.coerce.number().positive() });
const practiceTake = take.extend({ part: z.coerce.number().int().min(0).optional() });

/**
 * The files the site plays, downloads and uploads. They need a URL, a byte
 * range or a streamed body, which a server function does not give.
 */
export const fileRoutes = [
  route("GET", "/api/me/export", async ({ env, request }) => {
    const data = await exportAccount(connect(env), await requireSession(env, request));
    const day = new Date(data.exportedAt).toISOString().slice(0, 10);
    return Response.json(data, {
      headers: {
        "Content-Disposition": `attachment; filename="verbatim-${day}.json"`,
        "Cache-Control": "no-store",
      },
    });
  }),

  route("GET", "/api/lessons/:id/audio", async ({ env, request, id }) =>
    serveLessonAudio(connect(env), env.AUDIO, await requireSession(env, request), id, request),
  ),

  route("GET", "/api/runs/:id/words", async ({ env, request, id }) =>
    serveRunWords(connect(env), env.AUDIO, await requireSession(env, request), id, request),
  ),

  route("GET", "/api/annotations/:id/model", async ({ env, request, id }) =>
    serveModelTake(connect(env), env.AUDIO, await requireSession(env, request), id, request),
  ),

  route("PUT", "/api/annotations/:id/model", async ({ env, request, url, id }) => {
    const user = await requireSession(env, request);
    const size = declaredSize(request, MAX_MODEL_BYTES, "model recording");
    const { durationMs } = parseQuery(take, url);
    const db = connect(env);
    const annotation = await checkModelTake(db, user, id, durationMs);
    return Response.json(await saveModelTake(db, env.AUDIO, annotation, { request, size, durationMs }));
  }),

  route("GET", "/api/retries/:id/audio", async ({ env, request, id }) =>
    serveRetry(connect(env), env.AUDIO, await requireSession(env, request), id, request),
  ),

  route("POST", "/api/cards/:id/retries", async ({ env, request, url, id }) => {
    const user = await requireSession(env, request);
    const size = declaredSize(request, MAX_RETRY_BYTES, "retry");
    const { durationMs } = parseQuery(take, url);
    const db = connect(env);
    const card = await checkRetry(db, user, id, durationMs);
    const saved = await saveRetry(env, db, user, card, { request, size, durationMs });
    return Response.json(saved, { status: 201 });
  }),

  route("GET", "/api/practice/:id/audio", async ({ env, request, id }) =>
    servePractice(connect(env), env.AUDIO, await requireSession(env, request), id, request),
  ),

  route("POST", "/api/agenda/:id/takes", async ({ env, request, url, id }) => {
    const user = await requireSession(env, request);
    const size = declaredSize(request, MAX_PRACTICE_BYTES, "practice take");
    const { durationMs, part } = parseQuery(practiceTake, url);
    const db = connect(env);
    const target = await checkPractice(db, user, id, durationMs, part);
    const saved = await savePractice(env, db, user, target, { request, size, durationMs });
    return Response.json(saved, { status: 201 });
  }),
];
