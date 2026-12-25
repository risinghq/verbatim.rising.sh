import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import type { Plugin } from "vite";
import { people } from "./scripts/seed/people.ts";
import { SESSION_COOKIE, sessionCookieValue } from "./src/server/people/session-cookie.ts";

/**
 * Signs a browser in as a seeded person at `/as/<id>`, and lists them at `/as`.
 * Only the dev server has it: a build leaves the plugin out.
 */
export const signInAsSeeded: Plugin = {
  name: "sign-in-as-seeded",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use("/as", (request, response, next) => {
      const id = (request.url ?? "/").slice(1);
      if (id === "") {
        response.setHeader("content-type", "text/html; charset=utf-8");
        response.end(listOfPeople());
        return;
      }

      const person = people.find((each) => each.id === id && !each.deleted);
      if (!person) return next();
      sessionOf(person.id).then((cookie) => {
        response.setHeader("set-cookie", `${SESSION_COOKIE}=${cookie}; Path=/; HttpOnly; SameSite=Lax`);
        response.writeHead(302, { location: "/" }).end();
      }, next);
    });
  },
};

async function sessionOf(id: string): Promise<string> {
  const secret = parseEnv(readFileSync(`${import.meta.dirname}/.dev.vars`, "utf8")).SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET is empty in .dev.vars");
  return sessionCookieValue(secret, id, 0);
}

function listOfPeople(): string {
  const items = people
    .filter((person) => !person.deleted)
    .map(({ id, name, state }) => `<li><a href="/as/${id}">${name}</a><br />${state}</li>`);
  return `<!doctype html>
<meta name="viewport" content="width=device-width" />
<meta name="color-scheme" content="light dark" />
<title>Sign in as</title>
<style>
  body { font: 1rem/1.5 system-ui; max-width: 40rem; margin: 2rem auto; padding: 0 1rem }
  li { margin-block: 0.75rem }
</style>
<h1>Sign in as</h1>
<ul>${items.join("")}</ul>`;
}
