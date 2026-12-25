# The study loop

Every note a tutor or student writes becomes a card in the student's review
queue. `/trends` aggregates the pair's lessons. The server functions behind
`/review` are in [`data/study.ts`](../apps/web/src/data/study.ts).

| Page           | Student                 | Tutor                           |
| -------------- | ----------------------- | ------------------------------- |
| `/review`      | One due card at a time. | The student's deck.             |
| `/review/deck` | Their deck.             | The student's deck.             |
| `/review/anki` | The Anki export.        | The Anki export.                |
| `/questions`   | Questions to practise.  | The question bank, to write in. |

## Reviewing a card

A card shows the note's type, what to do with it, and the flagged line with the
marked word range if the note had one
([`routes/review/index.tsx`](../apps/web/src/routes/review/index.tsx)).

1. **Play original** plays the clip from that card's lesson recording, with the
   same 250 ms padding as the transcript. `space` plays it again.
2. On a **pronunciation** or **filler** card, or any card whose note has a
   correction, **Record** sits beside it. The first take opens the browser's
   microphone prompt. While recording, the button reads `Stop · m:ss`. After it
   stops, listen to the preview, then **Keep take** or **Discard**. Other cards
   show no recorder.
3. The newest take shows under the buttons, with the earlier ones folded. Both
   people can play a take. Only the person who recorded it can delete it.
4. The correction, tutor note, model recording and the link to the lesson stay
   hidden until you click **Show answer** or press `Enter` (or `f`). When the
   note's author recorded how to say it ([lessons.md](lessons.md)), **How to say
   it** plays it.
5. Under "How well can you say it now?", grade the card with **Again**,
   **Hard**, **Good** or **Easy**, or the keys `1` to `4`. Each button previews
   the next SM-2 interval (such as `1d`, `6d`, `16d`). The card leaves today's
   queue and returns when its next review is due. The header counts
   `n of m done today`.
6. When the queue is empty the page says "All done for today", or "No cards due"
   if nothing was graded, when the next card is due, and links to the questions.

## Practising questions

For the student, `/questions` lists interview questions to answer aloud
([`Practice.tsx`](../apps/web/src/study/Practice.tsx)). The
[question bank](interview.md#the-question-bank) comes first, then a fixed set in
[`starters.ts`](../apps/web/src/study/starters.ts), so the list is never empty.
A select narrows it to one topic. **Practise** opens a recorder on that
question. The recording stays in the browser and is never uploaded.

The tutor can also put a due card to the student during a lesson
([rooms.md](rooms.md#session-board)).

The shortcuts are ignored while typing in a field or a select, when a modifier
key is held, and for `space` or `Enter` on a focused button
([`keys.ts`](../apps/web/src/lib/keys.ts)).

## Deck browser

The deck ([`DeckPanel.tsx`](../apps/web/src/study/DeckPanel.tsx)) lists every
card in the student's queue, due and upcoming. A row is the line, the note's
type and when it is due, and opens to the answer. A deck of more than 10 cards
can be searched and filtered by note type or by schedule. Each schedule option
carries its count, and **Known well** means an interval of 21 days or more.
**Start this card over** (`resetCard`) returns a reviewed card to its initial
SM-2 state so it is due immediately.

## Anki export

`/review/anki` ([`AnkiPanel.tsx`](../apps/web/src/study/AnkiPanel.tsx)) exports
flashcards as a one-way `.apkg` package
([`apkg.ts`](../apps/web/src/anki/apkg.ts),
[`package.ts`](../apps/web/src/anki/package.ts),
[`format.ts`](../apps/web/src/anki/format.ts)):

- Built in the browser with `sql.js` (loaded on demand) and `fflate`, embedding
  a styled `Verbatim` note type, optional per-lesson subdecks, tutor model
  recordings (`[sound:…]`), and optionally the card's current SM-2 interval and
  ease factor.
- Each note gets a stable GUID derived from its card id so re-importing updates
  existing cards without duplicating them.
- Anki applies an exported interval only the first time it imports a card, and
  only with **Import any learning progress** ticked. Later imports update the
  text and audio and keep Anki's own schedule.
- Due dates are counted in Anki days, which start at 4am in the browser's time
  zone.
- A recording that no longer exists is left out. Any other failure to load one
  stops the export, because re-importing a note without its clip would erase the
  clip in Anki.
- Individual lessons can also be exported from the lesson's **Notes** tab.
  Verbatim remains the sole owner of the study schedule.

## Scheduling

[`scheduling.ts`](../apps/web/src/shared/scheduling.ts) implements SM-2:

- A pass (grade 3 or more) after zero passes schedules 1 day, after one pass 6
  days, and after that `round(interval × ease)`.
- A failure (grade below 3) sets the interval to 1 day, the consecutive-pass
  count `repetitions` to 0, and adds one to `lapses`.
- After every review, ease changes by
  `0.1 - (5 - grade) × (0.08 + (5 - grade) × 0.02)`, with a floor of 1.3. A new
  card starts at 2.5.
- `dueAt` is the review time plus the interval in days.

The four buttons map to SM-2 grades in
[`labels.ts`](../apps/web/src/lib/labels.ts):

| Button | Key | Grade | Ease change |
| ------ | --- | ----- | ----------- |
| Again  | `1` | 2     | -0.32       |
| Hard   | `2` | 3     | -0.14       |
| Good   | `3` | 4     | 0           |
| Easy   | `4` | 5     | +0.10       |

A failed card comes back the next day. There are no same-day learning steps. The
server function `grade` accepts the full SM-2 range 0 to 5; the UI sends 2 to 5.
The **Again** button uses grade 2: it stays in SM-2's failure band without the
larger ease penalty of grade 0.

## Card lifecycle

- **Creation.** `createAnnotation` writes the note and its `cards` row in one D1
  batch. `confirmSuggestion` does the same for a confirmed suggestion. Both
  build the statements with `insertAnnotation`
  ([`annotations.ts`](../apps/web/src/server/review/annotations.ts)). A new card
  is due immediately.
- **Editing.** `updateAnnotation` changes a note's text or type and leaves its
  card's schedule alone.
- **Deletion.** `removeAnnotation` deletes the card, every take on it with its
  audio, and the note's model recording.

## Takes

A take is a row in `takes`, on a card or on an agenda item
([lessons.md](lessons.md)), separate from the lesson audio. The browser records
with `getUserMedia` and `MediaRecorder`
([`recorder.ts`](../apps/web/src/lib/recorder.ts)). It asks for the site's own
microphone permission.

- **Container.** The recorder uses the first type the browser supports from
  `audio/webm;codecs=opus`, `audio/webm`, `audio/ogg;codecs=opus`, `audio/mp4`.
  A browser without `MediaRecorder` says so instead of showing a dead button.
- **Duration.** It is measured while recording and sent with the upload, since
  `MediaRecorder` writes WebM without one.
- **Upload.** `POST /api/cards/:id/takes?durationMs=` with the take as the body
  returns 201 and the take's id. `removeTake` removes it.
- **Limits.** The recorder stops itself at 60 seconds.
  [`checkCardTake`](../apps/web/src/server/study/takes.ts) refuses a duration
  that is not positive or exceeds 120 seconds, and a card holds at most 20
  takes. A take is at most 10 MB. Every check runs before the body is read, so a
  refused take stores nothing.
- **Which notes.** `pronunciation` and `filler` notes accept takes, and so does
  any note with a correction. `takesRetry` in
  [`notes.ts`](../apps/web/src/shared/notes.ts) decides it. The card hides the
  recorder for other notes, and `checkCardTake` refuses the upload. Changing a
  note's type or removing its correction later leaves its takes listed and
  playable but offers no new recording.
- **Playback.** Takes are served from `GET /api/takes/:id/audio`
  ([auth.md](auth.md#recording-audio)).
- **Scoring.** When a pronunciation worker is configured, each saved take is
  scored. See [scoring.md](scoring.md#take-scoring).

## Trends

The server function `trends`
([`trends.ts`](../apps/web/src/server/review/trends.ts)) reads every transcript
line and note of the pair's lessons and writes nothing.

The rates describe the student alone. A lesson where the student has no lines is
left out of the table.

- **Words per minute.** The student's words over the time they speak, which is
  the length of their lines added up. The tutor's turns and the pauses between
  lines do not count.
- **Filler rate.** `filler` notes on the student's lines, per 100 of their
  words.
- **In English.** The share of the student's words spoken on English lines, out
  of the words on lines whose language can be told
  ([Line language](lessons.md#line-language)). A lesson with no such line shows
  `–`.
- **Recurring words and sounds.** Notes grouped by what they flag, shown only
  when a term appears more than once. A note anchored to a range names the
  underlined words. A line-level note contributes the spans it quotes (`'th'`,
  `"much faster"`), which must sit on word boundaries; with no quotes, its own
  text. Terms are lowercased, and edge punctuation is stripped.
- **Notes.** How many notes the lesson has. Each row links to its lesson, newest
  first.
