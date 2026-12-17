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

Workers AI has no local runtime. By default the AI binding is not connected,
so the transcribe job fails and a lesson keeps its Meet captions. To run
Whisper from a local site, set `CLOUDFLARE_API_TOKEN` and start it with
`VERBATIM_REMOTE_AI=1 bun run dev`. Each call then runs on the account and
is billed.

## Packages

The repository is a Bun workspace of three packages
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
| `OPENPRONOUNCE_URL`, `OPENPRONOUNCE_KEY`, `OPENPRONOUNCE_SECRET` | Retry scoring ([scoring](scoring.md#setup)).                                                  |

Lesson analysis needs Replicate to reach the Worker, so it does not finish on
`localhost`.

## Scripts

At the root:

| Command             | Does                                                                       |
| ------------------- | -------------------------------------------------------------------------- |
| `bun run dev`       | The site and the Worker on `http://localhost:5173`.                        |
| `bun run format`    | Formats code and Markdown with oxfmt.                                      |
| `bun run lint`      | oxlint, with warnings as errors.                                           |
| `bun run typecheck` | Every package's `typecheck`.                                               |
| `bun run test`      | Every package's tests.                                                     |
| `bun run build`     | Every package's build.                                                     |
| `bun run check`     | Format check, lint, typecheck, test and build. CI runs this.               |
| `bun run e2e`       | The browser tests against a seeded local site ([e2e](#end-to-end-tests)).  |
| `bun run meet`      | The extension in a call, by hand ([e2e](#trying-the-extension-in-a-call)). |

In `apps/web`:

| Command                    | Does                                                                         |
| -------------------------- | ---------------------------------------------------------------------------- |
| `bun run build`            | Builds the site and the Worker into `.cloudflare/output`.                    |
| `bun run db:generate`      | Writes a migration in `drizzle/` from `src/server/db/schema.ts`.             |
| `bun run db:migrate:local` | Applies migrations to the local D1.                                          |
| `bun run types`            | Writes the binding types to `.cloudflare/types` from `cloudflare.config.ts`. |
| `bun run typecheck`        | `bun run types`, then tsc.                                                   |
| `bun run extension:zip`    | Builds the extension's site package and copies it into `public`.             |

In `apps/extension`:

| Command             | Does                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------ |
| `bun run dev`       | Runs the extension in a Chrome that WXT opens, rebuilding on change.                 |
| `bun run build`     | Builds the extension into `.output/chrome-mv3`.                                      |
| `bun run zip`       | Builds the Chrome Web Store package ([capture](capture.md#chrome-web-store)).        |
| `bun run zip:site`  | Builds the package the site serves ([capture](capture.md#installing-from-the-site)). |
| `bun run typecheck` | Generates WXT's types, then runs tsc.                                                |

## The extension against a local site

The extension talks to `https://verbatim.rising.sh` unless built with
`WXT_WEB_ORIGIN` ([capture.md](capture.md#configuration)). For the local site:

```sh
WXT_WEB_ORIGIN=http://localhost:5173 bun run --filter @verbatim/extension build
```

Load `apps/extension/.output/chrome-mv3` as an unpacked extension in
`chrome://extensions`, then open `http://localhost:5173/connect`.

## Adding a server call

Write a server function in the matching file of
[`src/data/`](../apps/web/src/data) when only the site calls it. Add an HTTP
endpoint under [`src/routes/`](../apps/web/src/routes) when something else needs
the URL, such as the extension, Replicate or an `<audio>` element, or when the
body is audio. Either one finds the caller with a helper from
[`context.ts`](../apps/web/src/server/context.ts), validates what it was sent,
and calls a feature module in `src/server/`
([auth](auth.md#who-can-read-and-write-what)).

## Changing the schema

Edit [`src/server/db/schema.ts`](../apps/web/src/server/db/schema.ts), then run
`bun run db:generate` in `apps/web` and commit the new file in
`apps/web/drizzle/`. Never edit a migration by hand.

## Tests

The Worker tests in `apps/web/test` run inside workerd through
`@cloudflare/vitest-plugin`, against a real local D1, R2 and Queue. Each test
starts from an empty database and a fixed clock
([`test/setup.ts`](../apps/web/test/setup.ts)). Replicate, OpenPronounce and
Google are faked by stubbing `fetch`. Workers AI has no local runtime, so the
tests run without remote bindings and stub `env.AI.run`.

Jobs go to a queue nothing consumes, so a test runs each job through the queue
handler itself ([`vitest.config.ts`](../apps/web/vitest.config.ts)). The
extension tests in `apps/extension/test` run in happy-dom.

## End-to-end tests

The browser tests in [`e2e/`](../e2e) run the real site and the real extension
in Chromium. The site runs on port 5199 (`E2E_PORT` changes it), so it can run
beside `bun run dev`. It starts from empty D1 and R2 state in `e2e/.state`,
migrated and seeded with a tutor, a student, lessons, notes and audio
([`seed.ts`](../e2e/src/seed.ts)). The seed makes its audio with `ffmpeg`. A
test signs in with a session cookie for a seeded user, so it needs
`SESSION_SECRET` in `apps/web/.dev.vars` and no Google login.

```sh
(cd e2e && bunx playwright install chromium)   # once
bun run e2e
E2E_HEADED=1 bun run e2e                       # watch the browser
```

The extension is built against the e2e site into its own output folder. Requests
to `meet.google.com` are answered with a fake call,
[`fixtures/meet.html`](../e2e/fixtures/meet.html). It renders captions with the
markup the extension reads from Meet and plays a tone for tab audio.
[`capture.spec.ts`](../e2e/tests/capture.spec.ts) presses the toolbar button,
plays a scripted conversation, stops the lesson, and reads the saved lines and
audio back from the site.

Chromium runs without `--use-fake-ui-for-media-stream` and
`--use-fake-device-for-media-stream`. With them, Chromium rejects tab capture as
if no device existed.

## Trying the extension in a call

```sh
bun run meet                   # the fake call, signed in as the tutor
bun run meet -- --user sam     # as the student
bun run meet -- --real         # real Meet
```

`bun run meet` starts the seeded e2e site and opens a Chromium with the
extension connected. The fake call has a box to type caption lines as either
speaker and a button that plays the test script. Start a lesson with the toolbar
button or Alt+Shift+V, then open `http://localhost:5199` to see it. With
`--real`, the browser opens real Meet in a profile kept in `e2e/.profile`, so
the Google login survives between runs. Close the browser to stop the site.
