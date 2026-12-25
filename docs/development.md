# Development

```sh
mise install                 # Bun and Node at the versions in mise.toml
bun install
cp apps/web/.dev.vars.example apps/web/.dev.vars   # then fill in the Google client
bun run --filter @verbatim/web db:migrate:local
bun run dev
```

`bun run dev` starts Vite with the Cloudflare plugin. The Worker, D1, R2 and the
Queue run locally in workerd, and their state lives in
`apps/web/.cloudflare/state`. Delete that folder to start from an empty
database.

## Seeded people

`bun run --filter @verbatim/web seed` replaces everything in the local database
with made-up people, one for each state a screen can be in: just signed up, a
pair with no lessons, a student after months of lessons, a tutor with a call
open. With the dev server up, open `http://localhost:5173/as`, which lists them,
and pick one to sign in. Only the dev server has that page.

A new state belongs in [`scripts/seed/`](../apps/web/scripts/seed): the person
in `people.ts`, what they have in `lessons.ts`. Look at a changed screen as each
person it can meet, on a phone too.

A lesson room needs `RTK_API_TOKEN`, so the seeded call is a linked one.

## Workers AI

Workers AI has no local runtime. By default the AI binding is not connected, so
the transcribe job fails and a lesson keeps its earlier lines. To run Whisper
from a local site, set `CLOUDFLARE_API_TOKEN` and start it with
`VERBATIM_REMOTE_AI=1 bun run dev`. Each call then runs on the account and is
billed.

## Packages

The repository is a Bun workspace of two packages
([architecture](architecture.md#packages)). Run a package's script with
`bun run --filter <name> <script>` or from inside its folder. Run `cf` and
`drizzle-kit` from `apps/web`, where their config lives.

## Local secrets

The Worker reads its secrets from `apps/web/.dev.vars`, which git ignores.
[`.dev.vars.example`](../apps/web/.dev.vars.example) lists every name.

| Name                                                             | Needed for                                                                                    |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `SESSION_SECRET`                                                 | Signing the session cookie. Any long random string.                                           |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                       | Sign-in. The OAuth client must list `http://localhost:5173/auth/google/callback` as redirect. |
| `REPLICATE_API_TOKEN`, `SCORING_CALLBACK_SECRET`                 | Lesson analysis ([scoring](scoring.md#setup)).                                                |
| `PRONUNCIATION_URL`, `PRONUNCIATION_KEY`, `PRONUNCIATION_SECRET` | Take scoring ([scoring](scoring.md#setup)).                                                   |
| `RTK_API_TOKEN`                                                  | Lesson rooms ([rooms](rooms.md#configuration)). Without it, entering a room answers 409.      |
| `BOT_URL`, `BOT_SECRET`                                          | The notes bot in Google Meet ([rooms](rooms.md#configuration)).                               |

Dev warns about each name that has no value. Only the first two rows are needed
to run the app. A new secret must also be declared in
[`cloudflare.config.ts`](../apps/web/cloudflare.config.ts), or dev leaves it
out.

Lesson analysis needs Replicate to reach the Worker, so it does not finish on
`localhost`.

## Scripts

At the root:

| Command             | Does                                                                   |
| ------------------- | ---------------------------------------------------------------------- |
| `bun run dev`       | The site and the Worker on `http://localhost:5173`.                    |
| `bun run format`    | Formats code and Markdown with oxfmt.                                  |
| `bun run lint`      | oxlint, with warnings as errors, and the check of who owns each style. |
| `bun run typecheck` | Every package's `typecheck`.                                           |
| `bun run test`      | Every package's tests.                                                 |
| `bun run build`     | Every package's build.                                                 |
| `bun run check`     | Format check, lint, typecheck, test and build. CI runs this.           |

In `apps/web`:

| Command                    | Does                                                                         |
| -------------------------- | ---------------------------------------------------------------------------- |
| `bun run build`            | Builds the site and the Worker into `.cloudflare/output`.                    |
| `bun run db:generate`      | Writes a migration in `drizzle/` from `src/server/db/schema.ts`.             |
| `bun run db:migrate:local` | Applies migrations to the local D1.                                          |
| `bun run seed`             | Replaces the local data with [seeded people](#seeded-people).                |
| `bun run types`            | Writes the binding types to `.cloudflare/types` from `cloudflare.config.ts`. |
| `bun run typecheck`        | `bun run types`, then tsc.                                                   |

## Adding a server call

Write a server function in the matching file of
[`src/data/`](../apps/web/src/data) when only the site calls it. Add an HTTP
endpoint under [`src/routes/`](../apps/web/src/routes) when something else needs
the URL, such as Replicate or an `<audio>` element, or when the body is audio.
Either one finds the caller with a helper from
[`context.ts`](../apps/web/src/server/people/context.ts), validates what it was
sent, and calls a feature module in `src/server/`
([auth](auth.md#who-can-read-and-write-what)).

## Changing the schema

Edit [`src/server/db/schema.ts`](../apps/web/src/server/db/schema.ts), then run
`bun run db:generate` in `apps/web` and commit the new file in
`apps/web/drizzle/`. Never edit a migration by hand.

CI applies a migration before it deploys, so the old Worker runs on the new
schema for a moment. A migration may only add. Drop or rename a column in a
later deploy, once no running code reads it.

## Tests

The Worker tests in `apps/web/test` run inside workerd through
`@cloudflare/vitest-plugin`, against a real local D1, R2 and Queue. Each test
starts from an empty database and a fixed clock
([`test/setup.ts`](../apps/web/test/setup.ts)). Replicate, the scorer and Google
are faked by stubbing `fetch`. Workers AI has no local runtime, so the tests run
without remote bindings and stub `env.AI.run`.

Jobs go to a queue nothing consumes, so a test runs each job through the queue
handler itself ([`vitest.config.ts`](../apps/web/vitest.config.ts)). RealtimeKit
is faked the same way as Replicate, by stubbing `fetch`.
