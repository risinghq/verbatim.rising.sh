import { MAX_LINES_PER_APPEND } from "@verbatim/contract";
import type { APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import { extensionUser } from "../../../../server/context";
import { parseBody, pathId } from "../../../../server/http";
import { appendLines } from "../../../../server/lessons";

const body = z.object({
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

export const POST: APIHandler = async (event) => {
  const { db, user, request } = await extensionUser();
  const { lines } = await parseBody(body, request);
  return Response.json(await appendLines(db, user, pathId(event), lines));
};
