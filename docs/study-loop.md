# The study loop

Every note a tutor or student writes becomes a card in the student's review
queue. `/review` shows one due card at a time. `/trends` aggregates the pair's
lessons. Both people can open both pages, and the queue is the student's either
way. Neither page needs the extension.

## Reviewing a card

`/review` has three tabs: **Study**, **Deck** and **Anki**.

A card in **Study** shows the note's type, its stage (`New`, `Learning` or
`Mature`), the lesson it came from and who wrote it, and the flagged line with
the marked word range if the note had one
([`Queue.tsx`](../apps/web/src/client/pages/Queue.tsx)). When multiple note
types are due, filter chips narrow the session to one type.

1. **Play original** plays the clip from that card's lesson recording, with the
   same 250 ms padding as the transcript. `space` plays it again.
2. On a **pronunciation** or **filler** card, or any card whose note has a
   correction, the **Say it again** section offers **Record a take**. The first
   take opens the browser's microphone prompt. While recording, the button reads
   `Stop · m:ss`. After it stops, listen to the preview, then **Keep take** or
   **Discard**. Other cards show no recorder.
3. Kept takes are listed under the recorder. Both people can play a take. Only
   the person who recorded it can delete it.
4. In **Flashcard mode** (the default; toggleable from the header to **Show
   all**), the correction, tutor note and model recording stay hidden until you
   click **Show answer** or press `Enter` (or `f`). When the note's author
   recorded how to say it ([lessons.md](lessons.md)), a player under it reads
   "Hear it said by …".
5. Under "How well can you say it now?", grade the card with **Again**,
   **Hard**, **Good** or **Easy**, or the keys `1` to `4`. Each button previews
   the next SM-2 interval (such as `1d`, `6d`, `16d`). The card leaves today's
   queue and returns when its next review is due. The header counts
   `n of m done today`.
6. When the queue is empty the page says "All done for today", or "Nothing to
   review" if nothing was graded, and when the next card is due.

The shortcuts are ignored while typing in a field or a select, when a modifier
key is held, and for `space` or `Enter` on a focused button
([`useKeys.ts`](../apps/web/src/client/lib/useKeys.ts)).

## Deck browser

The **Deck** tab (`GET /api/cards`,
[`DeckPanel.tsx`](../apps/web/src/client/pages/DeckPanel.tsx)) lists every card
in the student's queue—due and upcoming—with counts for due, new, learning and
mature cards (21+ day interval). Cards can be searched and filtered by schedule
or note type. Clicking **Reset** (`POST /api/cards/:id/reset`) returns a
reviewed card to its initial SM-2 state so it is due immediately.

## Anki export and sync

The **Anki** tab ([`AnkiPanel.tsx`](../apps/web/src/client/pages/AnkiPanel.tsx))
exports flashcards to Anki or syncs them directly with Anki Desktop:

- **`.apkg` package** ([`ankiApkg.ts`](../apps/web/src/client/lib/ankiApkg.ts)):
  built in the browser with `sql.js`, embedding a styled `Verbatim` note type,
  optional per-lesson subdecks, tutor model recordings (`[sound:…]`), and
  optionally the card's current SM-2 interval and ease factor. Each note gets a
  stable GUID derived from its card id so re-importing updates existing cards
  without duplicating them. Individual lessons can also be exported from the
  lesson's **Notes** tab.
- **`.tsv` text file** (`GET /api/anki/export.tsv`, formatted by
  [`anki.ts`](../packages/contract/src/anki.ts)): an Anki 2.1.54+ tab-separated
  file with `#separator:tab`, `#html:true`, `#deck column:1` and
  `#tags column:4` headers. Accepts optional `lessonId`, `deck` and
  `groupByLesson=1` query parameters.
- **AnkiConnect sync**
  ([`ankiConnect.ts`](../apps/web/src/client/lib/ankiConnect.ts)): talks
  directly from the browser to a local AnkiConnect instance
  (`http://127.0.0.1:8765`, add-on `2055492159`). Pushing creates the `Verbatim`
  note type and decks, uploads model audio, and updates or adds notes
  idempotently using the `verbatim-id-<cardId>` tag. Pulling reads reviewed
  cards back from Anki and updates Verbatim's SM-2 schedule via
  `POST /api/cards/sync-anki`.

## Scheduling

[`scheduling.ts`](../apps/web/src/worker/scheduling.ts) implements SM-2:

- A pass (grade 3 or more) after zero passes schedules 1 day, after one pass 6
  days, and after that `round(interval × ease)`.
- A failure (grade below 3) sets the interval to 1 day, the consecutive-pass
  count `repetitions` to 0, and adds one to `lapses`.
- After every review, ease changes by
  `0.1 - (5 - grade) × (0.08 + (5 - grade) × 0.02)`, with a floor of 1.3. A new
  card starts at 2.5.
- `dueAt` is the review time plus the interval in days.

The four buttons map to SM-2 grades in
[`labels.ts`](../apps/web/src/client/lib/labels.ts):

| Button | Key | Grade | Ease change |
| ------ | --- | ----- | ----------- |
| Again  | `1` | 2     | -0.32       |
| Hard   | `2` | 3     | -0.14       |
| Good   | `3` | 4     | 0           |
| Easy   | `4` | 5     | +0.10       |

A failed card comes back the next day. There are no same-day learning steps.
`POST /api/cards/:id/grade` accepts the full SM-2 range 0 to 5; the UI sends 2
to 5. The **Again** button uses grade 2: it stays in SM-2's failure band without
the larger ease penalty of grade 0.

## Card lifecycle

- **Creation.** `createAnnotation` writes the note and its `cards` row in one D1
  batch. `confirmSuggestion` does the same for a confirmed suggestion. Both
  build the statements with `insertAnnotation`
  ([`annotations.ts`](../apps/web/src/worker/annotations.ts)). A new card is due
  immediately.
- **Editing.** `updateAnnotation` changes a note's text or type and leaves its
  card's schedule alone.
- **Deletion.** `removeAnnotation` deletes the card, every retry on it, the
  stored audio of each, each retry's score, and the note's model recording.

## Retry recordings

A retry is a row in `retries`, separate from the lesson audio. The browser
records with `getUserMedia` and `MediaRecorder`
([`useMicRecorder.ts`](../apps/web/src/client/lib/useMicRecorder.ts)). This is
the website's own microphone permission, unrelated to the extension's.

- **Container.** The recorder uses the first type the browser supports from
  `audio/webm;codecs=opus`, `audio/webm`, `audio/ogg;codecs=opus`, `audio/mp4`.
  A browser without `MediaRecorder` says so instead of showing a dead button.
- **Duration.** It is measured while recording and sent with the upload, since
  `MediaRecorder` writes WebM without one.
- **Upload.** `POST /api/cards/:id/retries?durationMs=` with the take as the
  body returns 201 and the retry's id. `DELETE /api/retries/:id` removes it.
- **Limits.** The recorder stops itself at 60 seconds.
  [`checkRetry`](../apps/web/src/worker/retries.ts) refuses a duration that is
  not positive or exceeds 120 seconds, and a card holds at most 20 takes. A take
  is at most 10 MB. Every check runs before the body is read, so a refused take
  stores nothing.
- **Which notes.** `pronunciation` and `filler` notes accept takes, and so does
  any note with a correction. `takesRetry` in
  [`@verbatim/contract`](../packages/contract/src/index.ts) decides it. The card
  hides the recorder for other notes, and `checkRetry` refuses the upload.
  Changing a note's type or removing its correction later leaves its takes
  listed and playable but offers no new recording.
- **Playback.** Takes are served from `GET /api/retries/:id/audio`
  ([auth.md](auth.md#recording-audio)).
- **Scoring.** When a pronunciation worker is configured, each saved take is
  scored. See [scoring.md](scoring.md#retry-and-practice-scoring).

## Trends

`GET /api/trends` ([`trends.ts`](../apps/web/src/worker/trends.ts)) reads every
transcript line and note of the pair's lessons and writes nothing.

- **Words per minute.** All transcribed words over the time from the lesson
  start to the end of the last caption (the last line's `endMs`). A lesson with
  no captions has no rate and shows `—`.
- **Filler rate.** `filler` notes per 100 transcribed words.
- **Recurring words and sounds.** Notes grouped by what they flag, shown only
  when a term appears more than once. A note anchored to a range names the
  underlined words. A line-level note contributes the spans it quotes (`'th'`,
  `"much faster"`), which must sit on word boundaries; with no quotes, its own
  text. Terms are lowercased, and edge punctuation is stripped.
- **Per-lesson table.** Each lesson's note count by type, linked to its
  transcript.
