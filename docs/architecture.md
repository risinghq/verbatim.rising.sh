# Architecture

Verbatim is one Cloudflare Worker, written with Solid 2. It serves the site,
answers the site's calls, keeps data in D1, keeps audio in R2, and runs slow
work from a Queue. A lesson is held in a RealtimeKit room: the site joins the
call, and the Worker creates the meeting, records it and collects one audio
track per person ([rooms](rooms.md)).

```text
 Site ─────────────cookie─────────▶ ┌──────────────────────┐ ──▶ RealtimeKit API
  │ WebRTC                          │ Worker               │     (meetings, track
  ▼                                 │  /_server/*  site    │      recordings)
 RealtimeKit room                   │  /api/*   endpoints  │ ──▶ D1  (rows)
                                    │  /auth/*  Google     │ ──▶ R2  (audio)
                                    │  /scoring/*          │ ──▶ Queue verbatim-jobs ─┐
                                    └──────────────────────┘ ◀── queue handler ◀──────┘
                                       │            ▲                   │
                     POST prediction   │            │ GET /scoring/audio│ POST /score
                                       ▼            │ POST /scoring/... ▼
                                  Replicate (WhisperX)               apps/scorer (Modal)
```

## Packages

The repository is a Bun workspace. Each package has its own `package.json`,
scripts and dependencies.

| Package                         | Name               | Holds                                                                                     |
| ------------------------------- | ------------------ | ----------------------------------------------------------------------------------------- |
| [`apps/web`](../apps/web)       | `@verbatim/web`    | The site, the Worker, the migrations and their tests.                                     |
| [`apps/bot`](../apps/bot)       | `@verbatim/bot`    | The Meet notes bot, a Bun service ([meet bot](meet-bot.md)).                              |
| [`apps/scorer`](../apps/scorer) | `@verbatim/scorer` | The pronunciation scorer, a Python service on Modal ([scoring](scoring.md#take-scoring)). |

The Worker and the site are one package because they build and deploy as one
Worker.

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
   Google, Replicate, the scorer, audio players and downloads use them.
   [`middleware.ts`](../apps/web/src/middleware.ts) dispatches them and answers
   an unknown `/api/` path with a JSON 404.

A feature module throws `Refused`
([`errors.ts`](../apps/web/src/server/errors.ts)) with a status and a message.
`middleware.ts` turns it into `{ "error": message }` for an endpoint.
`worker.ts` turns it into `{ message, status }` for a server function.

[`queue.ts`](../apps/web/src/server/queue.ts) names the jobs the Worker queues
for itself, and any module can send one. The queue handler, `handleJobs` in
[`jobs.ts`](../apps/web/src/server/jobs.ts), runs all seven: `collect-tracks`,
`collect-mix`, `transcribe-piece`, `submit-run`, `expire-run`,
`cancel-prediction` and `score-take`.

## Pages

The browser renders every page. The build renders
[`Document.tsx`](../apps/web/src/Document.tsx) once, as the empty page shell in
`index.html`. [`App.tsx`](../apps/web/src/App.tsx) then shows sign-in, setup or
the site. [`router.ts`](../apps/web/src/router.ts) builds the site's routes from
the `.tsx` files in `src/routes/`.

| Folder in `apps/web/src`                    | Holds                                                                                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`routes/`](../apps/web/src/routes)         | Pages (`.tsx`) and HTTP endpoints (`.ts`).                                                                                                            |
| [`data/`](../apps/web/src/data)             | Server functions, the queries and actions that pages call.                                                                                            |
| [`server/`](../apps/web/src/server)         | Feature modules, which run only in the Worker.                                                                                                        |
| [`shared/`](../apps/web/src/shared)         | Names and shapes the Worker and the site both use, one file per subject.                                                                              |
| [`room/`](../apps/web/src/room)             | The parts of the lesson room: the call, the captured voice and the board.                                                                             |
| [`review/`](../apps/web/src/review)         | The parts of the lesson page.                                                                                                                         |
| [`marks/`](../apps/web/src/marks)           | What the pair puts on a line: notes, corrections, syllables, model takes, pen marks and rubrics. The room, the lesson page and the deck all use them. |
| [`study/`](../apps/web/src/study)           | The deck, the Anki panel and the questions to practise aloud.                                                                                         |
| [`setup/`](../apps/web/src/setup)           | Pairing for a new account.                                                                                                                            |
| [`anki/`](../apps/web/src/anki)             | Building the Anki package in the browser.                                                                                                             |
| [`ui/`](../apps/web/src/ui)                 | Buttons, chips, lists, panels and other parts that know nothing of lessons.                                                                           |
| [`components/`](../apps/web/src/components) | Sign-in, next steps and parts that several features share.                                                                                            |
| [`styles/`](../apps/web/src/styles)         | Design tokens, element defaults, tones and utilities.                                                                                                 |
| [`lib/`](../apps/web/src/lib)               | Browser helpers: the player, the recorder, text alignment.                                                                                            |

### Styles

A component owns its styles. `Board.tsx` reads `Board.module.css`, and no other
file imports that module. To change how something looks, open the module beside
the component that renders it.

- A file has one job. `App.tsx` decides between sign-in, setup and the app;
  `Shell.tsx` frames a page, `MainNav.tsx` holds the menu. A file may keep small
  parts that only it uses. A part gets its own file and module when it has its
  own reason to change: its own state, its own page, or a look with its own
  media queries.
- Another component adjusts one only from outside: it passes `class` for layout
  (`grow`, a margin, a width), or sets a custom property the component reads. A
  selector never reaches into another component.
- A look that two features need becomes a component, in `ui/` when it knows
  nothing of lessons and in `components/` when it does.
- `@risinghq/ui` draws buttons, fields and selects. `Button`, `Field` and
  `Select` in `ui/` put its `data-slot` names on the markup; a bare text input
  carries `data-slot="input"`, and a textarea `data-slot="textarea"`. A look the
  kit lacks goes in the part's own module.
- `styles/` holds what has no component: `kit.css` (the kit's sheets and the
  order of the layers), `tokens.css` (the values this app sets over the kit's),
  `global.css` (element defaults and the `data-tone` colours) and
  `utilities.css` (one-purpose layout classes). A class for one feature never
  goes there.
- Styles in `styles/` and `ui/` sit in cascade layers, so a feature's own module
  wins over them without a longer selector. The tokens stay outside the layers,
  so they win over the kit's.

Pages share these parts, so that one thing looks the same everywhere:

- `PageHeader` starts every page in the app. Content sits in one centred column.
  A page with two columns passes `wide` to use the whole width.
- `DocumentShell` frames a page outside the menu: setup, a guest's lesson, the
  privacy policy. Its text goes in a `DocumentColumn` under a plain `h1`.
- `Empty` says that a list, a tab or a page has nothing to show. A page that is
  missing or did not open is `PageMissing` or `PageFailed`, which use it.
- A row in a list is a `ListTitle` with a `ListDetail` under it. Its button goes
  in a `ListAction` at the end, and a row that opens uses `ListSummary`.
- `PlayButton` and `Seek` play every sound, from a word to a whole lesson.
- A page has at most one `primary` button. Buttons in a page header keep the
  default size.
- A heading stands above its `Panel`. Only a panel that asks for one next step,
  such as finding a partner, holds its own heading.

`bun run lint` runs [`check-styles.ts`](../apps/web/scripts/check-styles.ts),
which refuses a module read by another component, a class that does not exist or
that nothing uses, a token that nothing reads, and a feature class in `styles/`.
It cannot tell whether one file does two jobs, so a review has to.

## Worker modules

One module owns each rule, and other modules import it from there. No import
runs in a circle, and nothing in `server/` imports a page. Names and shapes that
the site also needs are in [`shared/`](../apps/web/src/shared).

A folder in `server/` holds one subject, in the groups below. What every subject
uses is at its root.

In the browser, `room/`, `review/` and `study/` never import each other. A part
two of them need goes to `marks/`, `components/` or `ui/`. `.oxlintrc.json`
holds that rule.

**People and access** (`people/`)

| File                                                                                                                                                                                                 | Owns                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| [`google.ts`](../apps/web/src/server/people/google.ts), [`handshake-cookie.ts`](../apps/web/src/server/people/handshake-cookie.ts), [`return-path.ts`](../apps/web/src/server/people/return-path.ts) | Google sign-in, and where it returns the person to.  |
| [`session.ts`](../apps/web/src/server/people/session.ts), [`session-cookie.ts`](../apps/web/src/server/people/session-cookie.ts), [`users.ts`](../apps/web/src/server/people/users.ts)               | The session cookie, and finding or creating a user.  |
| [`context.ts`](../apps/web/src/server/people/context.ts), [`http.ts`](../apps/web/src/server/http.ts), [`errors.ts`](../apps/web/src/server/errors.ts)                                               | Who is calling, parsing a request, and refusing one. |
| [`access.ts`](../apps/web/src/server/people/access.ts)                                                                                                                                               | Who may read or write a lesson or card.              |
| [`pairing.ts`](../apps/web/src/server/people/pairing.ts)                                                                                                                                             | Role, invite codes, pairing, leaving a partner.      |
| [`account.ts`](../apps/web/src/server/people/account.ts)                                                                                                                                             | Exporting and deleting an account.                   |

**Holding a lesson** (`lesson/`)

| File                                                                                                             | Owns                                                                       |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [`lessons.ts`](../apps/web/src/server/lesson/lessons.ts)                                                         | Planning, starting, naming and listing lessons, and playing the recording. |
| [`agenda.ts`](../apps/web/src/server/lesson/agenda.ts)                                                           | A lesson's topics and readings, and the questions and cards put on it.     |
| [`rooms.ts`](../apps/web/src/server/lesson/rooms.ts), [`realtime.ts`](../apps/web/src/server/lesson/realtime.ts) | The video room: its meeting, its two recordings, and ending it.            |
| [`calls.ts`](../apps/web/src/server/lesson/calls.ts), [`bot.ts`](../apps/web/src/server/lesson/bot.ts)           | A lesson in Meet or Zoom, and the notes bot that hears Meet.               |
| [`guests.ts`](../apps/web/src/server/lesson/guests.ts)                                                           | The guest link and the pass of a person without an account.                |
| [`turns.ts`](../apps/web/src/server/lesson/turns.ts)                                                             | Who starts and ends a turn, and tagging the answer it held.                |
| [`board.ts`](../apps/web/src/server/lesson/board.ts)                                                             | What the room shows next to the call.                                      |
| [`live.ts`](../apps/web/src/server/lesson/live.ts)                                                               | Hearing a piece of a voice into lines during the call.                     |

**Making the transcript** (`transcript/`)

| File                                                                                                                               | Owns                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [`recordings.ts`](../apps/web/src/server/transcript/recordings.ts)                                                                 | Collecting a room's recordings into R2 after it ends.                       |
| [`transcribe.ts`](../apps/web/src/server/transcript/transcribe.ts), [`webm.ts`](../apps/web/src/server/transcript/webm.ts)         | Cutting tracks into pieces and transcribing each one.                       |
| [`whisper.ts`](../apps/web/src/server/transcript/whisper.ts)                                                                       | The Whisper request, and which of its words are speech.                     |
| [`transcript.ts`](../apps/web/src/server/transcript/transcript.ts), [`reanchor.ts`](../apps/web/src/server/transcript/reanchor.ts) | Grouping words into lines, replacing the live ones, and moving their marks. |
| [`lines.ts`](../apps/web/src/server/transcript/lines.ts), [`language.ts`](../apps/web/src/server/transcript/language.ts)           | Reading a lesson's lines, and the language of each.                         |

**Reviewing it** (`review/`)

| File                                                                                                                 | Owns                                                               |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [`review.ts`](../apps/web/src/server/review/review.ts)                                                               | Everything the lesson page shows, read at once.                    |
| [`annotations.ts`](../apps/web/src/server/review/annotations.ts), [`ink.ts`](../apps/web/src/server/review/ink.ts)   | Notes with their review cards and model recordings, and pen marks. |
| [`interview.ts`](../apps/web/src/server/review/interview.ts)                                                         | The question bank, answer segments and rubrics.                    |
| [`scoring.ts`](../apps/web/src/server/review/scoring.ts), [`whisperx.ts`](../apps/web/src/server/review/whisperx.ts) | An analysis run on Replicate, and which of its words are unclear.  |
| [`suggestions.ts`](../apps/web/src/server/review/suggestions.ts)                                                     | The drafts a run leaves for the tutor to confirm or dismiss.       |
| [`search.ts`](../apps/web/src/server/review/search.ts), [`trends.ts`](../apps/web/src/server/review/trends.ts)       | Searching and measuring across the viewer's lessons.               |

**Studying** (`study/`)

| File                                                        | Owns                                                       |
| ----------------------------------------------------------- | ---------------------------------------------------------- |
| [`cards.ts`](../apps/web/src/server/study/cards.ts)         | The study queue, deck browser, grading and schedule reset. |
| [`takes.ts`](../apps/web/src/server/study/takes.ts)         | Every take, on a card or an agenda item, and its score.    |
| [`pronounce.ts`](../apps/web/src/server/study/pronounce.ts) | The request that scores a take.                            |

**Shared**

| File                                                                                                         | Owns                                                                   |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| [`queue.ts`](../apps/web/src/server/queue.ts), [`jobs.ts`](../apps/web/src/server/jobs.ts)                   | The jobs the Worker queues for itself, and the handler that runs them. |
| [`storage.ts`](../apps/web/src/server/storage.ts)                                                            | R2 uploads, and serving an object with ETag and range support.         |
| [`crypto.ts`](../apps/web/src/server/crypto.ts), [`clock.ts`](../apps/web/src/server/clock.ts)               | Tokens, hashes and signatures, and the time in seconds.                |
| [`db/schema.ts`](../apps/web/src/server/db/schema.ts), [`db/client.ts`](../apps/web/src/server/db/client.ts) | The drizzle schema and the D1 client.                                  |

## Data model

All tables are in [`db/schema.ts`](../apps/web/src/server/db/schema.ts).
Migrations in `apps/web/drizzle/` are generated from it.

```text
users ─┬─ partner_id ─▶ users
       └─ tutor_id / student_id ─▶ lessons ─┬─▶ agenda_items ─▶ takes
                                            ├─▶ guests
                                            ├─▶ lesson_tracks
                                            ├─▶ turns ─▶ agenda_items
                                            ├─▶ lines ─▶ ink_strokes
                                            ├─▶ annotations ─▶ cards ─▶ takes
                                            ├─▶ segments ─▶ questions
                                            └─▶ runs ─▶ suggestions
```

| Table           | Holds                                                                                                                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`         | Google email, an editable name, the Google `picture` address, `role`, `partner_id`, `room_notice_at`, a one-time `invite_code`, `session_version`, and `deleted_at` on a deleted account's stand-in.                                                                                              |
| `lessons`       | One lesson: tutor, student, an optional `title`, times, `status` (`planned` before it records), the room (`meeting_id`, `recording_id`, `mix_recording_id`) or the Meet or Zoom link (`meet_url`), the secret of its guest link (`guest_code`), the recording (`audio_key`, duration and offset). |
| `guests`        | A person who joined a lesson by link, without an account: the name they typed and when. Their id is a speaker id.                                                                                                                                                                                 |
| `lesson_tracks` | One person's audio track in a room lesson: the speaker (a user or a guest), its R2 key and its offset from the lesson start.                                                                                                                                                                      |
| `agenda_items`  | A topic or reading on a lesson: `kind`, the topic or reading title, the passage, and `author_id`.                                                                                                                                                                                                 |
| `turns`         | One stretch of a lesson spent on an agenda item: who started it, and its start and end times. A lesson has at most one open turn.                                                                                                                                                                 |
| `lines`         | One transcript line: text, `start_ms`, `end_ms`, `ord`, and the speaker. Text and `ord` never change.                                                                                                                                                                                             |
| `ink_strokes`   | One pen stroke over a line, anchored to a word's character range.                                                                                                                                                                                                                                 |
| `annotations`   | A note on a line: `type`, an optional character range, the text, an optional `correction`, `author_id`, `source` (`tutor` or `auto`), and the author's model recording (`model_audio_key`, duration).                                                                                             |
| `cards`         | SM-2 state for one note, in the student's queue.                                                                                                                                                                                                                                                  |
| `takes`         | A recording of the student on a card or an agenda item, never both: its R2 key, duration, `recorded_by`, the words it should say, and its score.                                                                                                                                                  |
| `questions`     | The question bank: topic, difficulty, prompt, tags.                                                                                                                                                                                                                                               |
| `segments`      | Transcript lines where the student answered one question, with the tutor's rubric.                                                                                                                                                                                                                |
| `runs`          | One WhisperX analysis of a lesson: status, prediction id, counts, error, `words_key`.                                                                                                                                                                                                             |
| `suggestions`   | A flagged word waiting for the tutor: note, range, confidence, `status`, and once confirmed the `annotation_id`.                                                                                                                                                                                  |

Rows hold R2 keys, never URLs. Audio is read only through the routes in
[auth](auth.md#recording-audio) and [scoring](scoring.md#worker-authorization).
