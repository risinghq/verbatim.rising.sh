import { execFile } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { D1_DATABASE_ID } from "../../apps/web/resources";
import { SESSION_COOKIE, sessionCookieValue } from "../../apps/web/src/server/session-cookie";

export const ROOT = resolve(import.meta.dirname, "../..");
export const WEB = resolve(ROOT, "apps/web");
export const EXTENSION = resolve(ROOT, "apps/extension");

/** A port of its own, so the e2e site runs beside `bun run dev`. */
export const PORT = Number(process.env.E2E_PORT ?? 5199);
export const ORIGIN = `http://localhost:${PORT}`;

/** D1 and R2 for the e2e site. The dev site keeps `apps/web/.cloudflare/state`. */
export const STATE_DIR = resolve(import.meta.dirname, "../.state");

/** The env the web dev server and cf need to share the e2e state. */
export const siteEnv = { ...process.env, VERBATIM_STATE_DIR: STATE_DIR };

/**
 * Runs a command to completion and throws with its stderr on failure. Node
 * runs these helpers under Playwright and Bun runs them under `bun run meet`,
 * so they use Node's APIs only.
 */
export async function run(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
) {
  await promisify(execFile)(command, args, { ...options, maxBuffer: 64 * 1024 * 1024 });
}

/** Runs the cf CLI against the e2e site's local D1 and R2. */
export function cf(...args: string[]) {
  return run("bunx", ["cf", ...args, "--local", "--persist-to", STATE_DIR], { cwd: WEB });
}

/** Drops the e2e site's data and applies every migration to an empty database. */
export async function resetState(): Promise<void> {
  await rm(STATE_DIR, { recursive: true, force: true });
  await cf("d1", "migrations", "apply", D1_DATABASE_ID, "--dir", "drizzle");
}

async function sessionSecret(): Promise<string> {
  const vars = await readFile(resolve(WEB, ".dev.vars"), "utf8").catch(() => "");
  const secret = /^SESSION_SECRET=(.+)$/m.exec(vars)?.[1]?.trim();
  if (!secret) throw new Error("apps/web/.dev.vars has no SESSION_SECRET. See docs/development.md.");
  return secret;
}

/** A cookie that signs the browser in to the e2e site as a seeded user. */
export async function sessionCookie(userId: string) {
  return {
    name: SESSION_COOKIE,
    value: await sessionCookieValue(await sessionSecret(), userId, 0),
    domain: "localhost",
    path: "/",
    httpOnly: true,
    secure: true,
  };
}
