import { MAX_LINES_PER_APPEND } from "@verbatim/contract";
import { z } from "zod";
import { tokenUser } from "../api-tokens";
import { connect } from "../db/client";
import { parseBody, parseQuery, route } from "../http";
import {
  appendLines,
  attachAudio,
  finishCapture,
  finishWithoutAudio,
  MAX_LESSON_BYTES,
  startLesson,
} from "../lessons";
import { declaredSize } from "../storage";

const lines = z.object({
  lines: z
    .array(
      z.object({
        order: z.number().int().nonnegative(),
        text: z.string().min(1).max(5000),
        startMs: z.number().int().nonnegative(),
        endMs: z.number().int().nonnegative(),
        speakerLabel: z.string().max(200).optional(),
      }),
    )
    .max(MAX_LINES_PER_APPEND, `Send at most ${MAX_LINES_PER_APPEND} lines at a time`),
});

const recording = z.object({
  durationMs: z.coerce.number().int().nonnegative(),
  offsetMs: z.coerce.number().int().default(0),
});

/**
 * The capture API of the browser extension. It takes the bearer token and not
 * the site's cookie. Installed extensions call these paths, so they cannot
 * change without a new extension release.
 */
export const extensionRoutes = [
  route("POST", "/api/lessons", async ({ env, request }) => {
    const user = await tokenUser(env, request);
    return Response.json(await startLesson(connect(env), user), { status: 201 });
  }),

  route("POST", "/api/lessons/:id/lines", async ({ env, request, id }) => {
    const user = await tokenUser(env, request);
    const body = await parseBody(lines, request);
    return Response.json(await appendLines(connect(env), user, id, body.lines));
  }),

  route("POST", "/api/lessons/:id/finish", async ({ env, request, id }) => {
    const user = await tokenUser(env, request);
    return Response.json({ status: await finishCapture(connect(env), user, id) });
  }),

  route("POST", "/api/lessons/:id/abandon-audio", async ({ env, request, id }) => {
    const user = await tokenUser(env, request);
    return Response.json({ status: await finishWithoutAudio(connect(env), user, id) });
  }),

  route("PUT", "/api/lessons/:id/audio", async ({ env, request, url, id }) => {
    const user = await tokenUser(env, request);
    const size = declaredSize(request, MAX_LESSON_BYTES, "recording");
    const { durationMs, offsetMs } = parseQuery(recording, url);
    const status = await attachAudio(connect(env), env.AUDIO, user, id, {
      request,
      size,
      durationMs,
      offsetMs,
    });
    return Response.json({ status });
  }),
];
