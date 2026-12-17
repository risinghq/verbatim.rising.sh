# Architecture

Verbatim is one Cloudflare Worker, written with Solid 2. It serves the site,
answers the site's calls, keeps data in D1, keeps audio in R2, and runs slow
work from a Queue. A Chrome extension captures a Google Meet lesson and sends it
to the same Worker.

```text
 Chrome extension ──bearer token──▶ ┌──────────────────────┐ ◀──cookie── Site
 (captions, mixed audio)            │ Worker               │
                                    │  /_server/*  site    │
                                    │  /api/*   endpoints  │ ──▶ D1  (rows)
                                    │  /auth/*  Google     │ ──▶ R2  (audio)
                                    │  /scoring/*          │ ──▶ Queue verbatim-jobs ─┐
                                    └──────────────────────┘ ◀── queue handler ◀──────┘
                                       │            ▲                   │
                     POST prediction   │            │ GET /scoring/audio│ POST /pronunciation
                                       ▼            │ POST /scoring/... ▼
                                  Replicate (WhisperX)               OpenPronounce (Modal)
```

## Packages

The repository is a Bun workspace. Each package has its own `package.json`,
scripts and dependencies.

| Package                                     | Name                  | Holds                                                                 |
| ------------------------------------------- | --------------------- | --------------------------------------------------------------------- |
| [`apps/web`](../apps/web)                   | `@verbatim/web`       | The site, the Worker, the migrations and their tests.                 |
| [`apps/extension`](../apps/extension)       | `@verbatim/extension` | The Chrome extension, built with WXT and released on its own version. |
| [`packages/contract`](../packages/contract) | `@verbatim/contract`  | Names and shapes the Worker, the site and the extension share.        |

The Worker and the site are one package because they build and deploy as one
Worker. `@verbatim/contract` ships its TypeScript source, and each app compiles
it in its own build.

## Request path

[`worker.ts`](../apps/web/src/worker.ts) is the Worker's entry. The
`runWorkerFirst` list in
[`cloudflare.config.ts`](../apps/web/cloudflare.config.ts) names the paths that
reach it. Any other path is a static asset, or `index.html` when no file
matches.

1. `/_server/*` carries the site's own calls. Each one is a server function in
   [`src/data/`](../apps/web/src/data). It reads the session cookie, validates
   its arguments with zod and calls one feature module.
2. `/auth/*`, `/logout`, `/scoring/*` and `/api/*` are plain HTTP endpoints in
   [`src/routes/`](../apps/web/src/routes), where the file path is the URL.
   Google, Replicate, OpenPronounce, the extension, audio players and downloads
   use them. [`middleware.ts`](../apps/web/src/middleware.ts) dispatches them
   and answers an unknown `/api/` path with a JSON 404.

A feature module throws `Refused`
([`errors.ts`](../apps/web/src/server/errors.ts)) with a status and a message.
`middleware.ts` turns it into `{ "error": message }` for an endpoint.
`worker.ts` turns it into `{ message, status }` for a server function.

The queue handler, `handleJobs` in [`jobs.ts`](../apps/web/src/server/jobs.ts),
runs seven jobs: `transcribe`, `transcribe-piece`, `submit-run`, `expire-run`,
`cancel-prediction`, `score-retry` and `score-practice`.

## Pages

The browser renders every page. The build renders
[`Document.tsx`](../apps/web/src/Document.tsx) once, as the empty page shell in
`index.html`. [`App.tsx`](../apps/web/src/App.tsx) then shows sign-in, setup or
the site. [`router.ts`](../apps/web/src/router.ts) builds the site's routes from
the `.tsx` files in `src/routes/`.

| Folder in `apps/web/src`                    | Holds                                                      |
| ------------------------------------------- | ---------------------------------------------------------- |
| [`routes/`](../apps/web/src/routes)         | Pages (`.tsx`) and HTTP endpoints (`.ts`).                 |
| [`data/`](../apps/web/src/data)             | Server functions, the queries and actions that pages call. |
| [`server/`](../apps/web/src/server)         | Feature modules, which run only in the Worker.             |
| [`review/`](../apps/web/src/review)         | The parts of the lesson page.                              |
| [`study/`](../apps/web/src/study)           | The deck and Anki panels.                                  |
| [`setup/`](../apps/web/src/setup)           | Pairing and recording consent for a new account.           |
| [`anki/`](../apps/web/src/anki)             | Building the Anki package in the browser.                  |
| [`components/`](../apps/web/src/components) | Sign-in, install steps and next steps.                     |
| [`lib/`](../apps/web/src/lib)               | Browser helpers: the player, the recorder, text alignment. |

## Worker modules

| File                                                                                                                                              | Owns                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [`google.ts`](../apps/web/src/server/google.ts), [`session.ts`](../apps/web/src/server/session.ts), [`users.ts`](../apps/web/src/server/users.ts) | Google sign-in, the session cookie, finding or creating a user.            |
| [`context.ts`](../apps/web/src/server/context.ts), [`http.ts`](../apps/web/src/server/http.ts)                                                    | Who is calling, and parsing a request.                                     |
| [`api-tokens.ts`](../apps/web/src/server/api-tokens.ts), [`login-limit.ts`](../apps/web/src/server/login-limit.ts)                                | Bearer tokens for the extension and the lockout after unknown tokens.      |
| [`pairing.ts`](../apps/web/src/server/pairing.ts)                                                                                                 | Role, invite codes, pairing, leaving a partner, consent.                   |
| [`account.ts`](../apps/web/src/server/account.ts)                                                                                                 | Exporting and deleting an account.                                         |
| [`access.ts`](../apps/web/src/server/access.ts)                                                                                                   | Who may read or write a lesson or card.                                    |
| [`lessons.ts`](../apps/web/src/server/lessons.ts)                                                                                                 | Planning, renaming and starting a lesson, caption lines, the recording.    |
| [`agenda.ts`](../apps/web/src/server/agenda.ts)                                                                                                   | A lesson's topics and readings.                                            |
| [`search.ts`](../apps/web/src/server/search.ts)                                                                                                   | Searching titles, agendas, lines and notes across the viewer's lessons.    |
| [`review.ts`](../apps/web/src/server/review.ts)                                                                                                   | The lesson list and one lesson's transcript, notes, segments and analysis. |
| [`annotations.ts`](../apps/web/src/server/annotations.ts)                                                                                         | Note writes and their review cards.                                        |
| [`cards.ts`](../apps/web/src/server/cards.ts)                                                                                                     | The study queue, deck browser, grading and schedule reset.                 |
| [`retries.ts`](../apps/web/src/server/retries.ts)                                                                                                 | Retry takes and their OpenPronounce score.                                 |
| [`practice.ts`](../apps/web/src/server/practice.ts)                                                                                               | Practice takes on agenda items and their score.                            |
| [`pronounce.ts`](../apps/web/src/server/pronounce.ts)                                                                                             | The OpenPronounce request both kinds of take use.                          |
| [`interview.ts`](../apps/web/src/server/interview.ts)                                                                                             | The question bank, answer segments and rubrics.                            |
| [`scoring.ts`](../apps/web/src/server/scoring.ts)                                                                                                 | Lesson analysis runs, flagging words, suggestions.                         |
| [`transcribe.ts`](../apps/web/src/server/transcribe.ts), [`webm.ts`](../apps/web/src/server/webm.ts)                                              | The Whisper transcript that replaces a recording's caption lines.          |
| [`trends.ts`](../apps/web/src/server/trends.ts)                                                                                                   | Aggregates across the viewer's lessons.                                    |
| [`storage.ts`](../apps/web/src/server/storage.ts)                                                                                                 | Serving an R2 object with ETag and range support.                          |
| [`db/schema.ts`](../apps/web/src/server/db/schema.ts), [`db/client.ts`](../apps/web/src/server/db/client.ts)                                      | The drizzle schema and the D1 client.                                      |
| [`packages/contract`](../packages/contract/src/index.ts)                                                                                          | Names and shapes the Worker, the site and the extension share.             |

## Data model

All tables are in [`db/schema.ts`](../apps/web/src/server/db/schema.ts).
Migrations in `apps/web/drizzle/` are generated from it.

```text
users ─┬─ partner_id ─▶ users
       ├─▶ api_tokens
       └─ tutor_id / student_id ─▶ lessons ─┬─▶ agenda_items ─▶ practice_takes
                                            ├─▶ lines
                                            ├─▶ annotations ─▶ cards ─▶ retries ─▶ retry_scores
                                            ├─▶ segments ─▶ questions
                                            └─▶ runs ─▶ suggestions
```

| Table            | Holds                                                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`          | Google email, an editable name, the Google `picture` address, `role`, `partner_id`, `recording_consent`, a one-time `invite_code`, `session_version`, and `deleted_at` on a deleted account's stand-in. |
| `login_attempts` | Failed bearer tokens per address and any lockout.                                                                                                                                                       |
| `api_tokens`     | An extension token: its name, SHA-256 and last use.                                                                                                                                                     |
| `lessons`        | One lesson: tutor, student, an optional `title`, times, `status` (`planned` before it records), the recording (`audio_key`, duration, offset) and both consent values as they were at the start.        |
| `agenda_items`   | A topic or reading on a lesson: `kind`, the topic or reading title, the passage, and `author_id`.                                                                                                       |
| `practice_takes` | A take on an agenda item: its R2 key, duration, `recorded_by`, the reading part it reads, and its OpenPronounce result.                                                                                 |
| `lines`          | One caption line: text, `start_ms`, `end_ms`, `ord`, and the speaker. Text and `ord` never change.                                                                                                      |
| `annotations`    | A note on a line: `type`, an optional character range, the text, an optional `correction`, `author_id`, `source` (`tutor` or `auto`), and the author's model recording (`model_audio_key`, duration).   |
| `cards`          | SM-2 state for one note, in the student's queue.                                                                                                                                                        |
| `retries`        | A student's take at a flagged phrase: its R2 key and duration.                                                                                                                                          |
| `retry_scores`   | OpenPronounce's result for one take.                                                                                                                                                                    |
| `questions`      | The question bank: topic, difficulty, prompt, tags.                                                                                                                                                     |
| `segments`       | Transcript lines where the student answered one question, with the tutor's rubric.                                                                                                                      |
| `runs`           | One WhisperX analysis of a lesson: status, prediction id, counts, error, `words_key`.                                                                                                                   |
| `suggestions`    | A flagged word waiting for the tutor: note, range, confidence, `status`, and once confirmed the `annotation_id`.                                                                                        |

Rows hold R2 keys, never URLs. Audio is read only through the routes in
[auth](auth.md#recording-audio) and [scoring](scoring.md#worker-authorization).
