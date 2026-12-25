# Reviewing a lesson

`/` lists the pair's lessons
([`routes/index.tsx`](../apps/web/src/routes/index.tsx)). Planned lessons come
first under **Up next**, oldest first, then past lessons, newest first. Each row
shows the title or the date, the start time, the recording's length, how many
notes it carries and, on one line, the agenda's topics and reading titles. A
past lesson that is not `ready` carries a status badge. Opening a lesson goes to
`/lessons/<id>`
([`routes/lessons/[id]/index.tsx`](../apps/web/src/routes/lessons/[id]/index.tsx)).

Lesson status is one of `planned`, `recording`, `processing`, `ready` and
`incomplete`. See [rooms.md](rooms.md) for how a lesson reaches each.

The server functions named below are in
[`data/lessons.ts`](../apps/web/src/data/lessons.ts), and those for notes are in
[`data/study.ts`](../apps/web/src/data/study.ts).

## Planning a lesson

**Plan a lesson** on `/` calls `planLesson` and opens the new plan. A plan holds
a title and an agenda, and no recording. The next room the pair opens records
into their oldest plan, so the transcript lands next to its agenda
([rooms.md](rooms.md#how-it-works)). Once the lesson is held, its plan is at
`/lessons/<id>/plan`
([`plan.tsx`](../apps/web/src/routes/lessons/[id]/plan.tsx)), linked from the
lesson's header.

- **Title.** Either person renames a lesson, planned or past, with
  `renameLesson`. A title is at most 120 characters. A blank title clears it,
  and the lesson shows its date instead.
- **Agenda.** Either person adds items with **Add to the plan**, before the
  lesson or after it. An empty plan shows the form at once
  ([`agenda.ts`](../apps/web/src/server/lesson/agenda.ts),
  [`AgendaPanel.tsx`](../apps/web/src/review/AgendaPanel.tsx)). An item is a
  **topic** of at most 300 characters, or a **reading**: a title and the passage
  the student reads aloud, at most 6000 characters. A lesson holds at most 30
  items. Both people see every item; only its author edits or removes it. The
  server functions are `addAgendaItem`, `editAgendaItem` and `removeAgendaItem`.
  The tutor can also add a question from their bank with `addBankQuestion`. The
  picker ([`AddFrom.tsx`](../apps/web/src/components/AddFrom.tsx)) leaves out
  the questions already on the agenda.
- **Practice takes.** The student records takes on an item at home, and both
  people can play them. The latest take shows and the earlier ones are folded
  ([`takes.ts`](../apps/web/src/server/study/takes.ts),
  [`Takes.tsx`](../apps/web/src/components/Takes.tsx)). A topic take is free
  speech and is not scored. A reading is split by `readingParts` in
  [`agenda.ts`](../apps/web/src/shared/agenda.ts) into paragraphs, and a
  paragraph longer than 600 characters into runs of whole sentences. A take
  reads one part, and its score is shown under that part
  ([scoring.md](scoring.md#take-scoring)). A take whose part no longer matches
  the edited reading is listed under "Takes on an earlier version".
  `POST /api/agenda/:id/takes?durationMs=&part=` takes the audio as the body, at
  most 10 MB and 3 minutes, and `part` only for a reading. An item holds at most
  50 takes. `removeTake` removes a take. Deleting the item or the plan deletes
  its takes and their audio.
- **Deleting.** **Delete plan** calls `removePlan`. Only a planned lesson can be
  deleted; any other gets 409.

## Searching lessons

The search box on `/` calls `search` once the query has two characters
([`search.ts`](../apps/web/src/server/review/search.ts)). It matches the query
literally, ignoring ASCII case, across the viewer's lessons:

| Kind     | Matches                                                               |
| -------- | --------------------------------------------------------------------- |
| `title`  | A lesson title.                                                       |
| `agenda` | A topic, a reading title, or a reading passage shown as an excerpt.   |
| `line`   | A transcript line.                                                    |
| `note`   | A note's text or its correction. The hit shows whichever one matched. |

Each kind returns at most 20 hits, newest lesson first. A line or note hit opens
the lesson at that line with `?line=<id>`.

## The review screen

The transcript fills the main pane, grouped by speaker. The title above it is
editable. The side pane has at most three tabs, and a tab label carries its
count:

- **Notes**, always. The tutor also finds the drafts of an analysis here, under
  **Suggested notes** ([scoring.md](scoring.md#reviewing-drafts)).
- **Answers**, when the lesson has any: each question the pair worked through in
  the room ([Session board](rooms.md#session-board)) with the notes on its
  lines, and each tagged answer ([interview.md](interview.md)).
- **Reading**, when the agenda has a reading
  ([Reading review](#reading-review)).

The pane opens on Answers when the pair worked through questions, and on Notes
otherwise or when the page was opened at a line with `?line=`.

A screen up to 64rem wide shows one pane at a time. **Transcript** is then the
first tab, and the page opens on it where a wide screen would open on Notes. The
tabs and the player stay at the top while the page scrolls. Going to a line from
a note or a question shows the transcript at that line, and the Transcript tab
returns to where the reader left it.

| Action                          | Result                                              |
| ------------------------------- | --------------------------------------------------- |
| Click a line's time             | Plays that line and stops at the end of the clip.   |
| `j` / `↓`, `k` / `↑`            | Move to the next or previous line.                  |
| `space`                         | Plays the current line, or stops it.                |
| `p`                             | Plays the recording on from the playhead, or stops. |
| `n`                             | Opens the note composer on the whole current line.  |
| Select words inside one line    | Opens the note composer anchored to the selection.  |
| Select across two or more lines | The tutor tags them as an interview answer.         |
| **Note** button on a line       | Opens the note composer on the whole line.          |

On a touch screen, selecting text shows a button at the bottom of the screen,
**Note these words** or **Tag these lines as an answer**. The action waits for
it because the person may still be moving the selection's handles
([`Selectable.tsx`](../apps/web/src/marks/Selectable.tsx)).

In the composer, `Ctrl+Enter` saves and `Escape` closes. The shortcuts are
ignored while typing in a field and when a modifier key is held
([`keys.ts`](../apps/web/src/lib/keys.ts)).

### Line language

A lesson switches between Spanish and English. Whisper transcribes a whole
lesson under one language setting, so it cannot say which line switched.
[`language.ts`](../apps/web/src/server/transcript/language.ts) judges each line
when the review is read. It counts common words that belong to one language
only, and counts a word with any of `áéíóúñ¿¡` as Spanish. The language with
more words wins. A tie, or a line with no telling word, has no language. Nothing
is stored, so a better detector can replace it without a migration.

The transcript names the language beside the speaker where the talk changes
language, not on every line.

## Notes

A note has one of six types, each with its own highlight colour:
`pronunciation`, `grammar`, `word-choice`, `filler`, `interview-structure`,
`technical`. The composer is `NoteComposer` in
[`Transcript.tsx`](../apps/web/src/review/Transcript.tsx).

- A note anchors to a character range inside one line (`charStart`, `charEnd`),
  or to the whole line when it has none. Transcript text never changes after it
  is written, so ranges stay valid. A range that covers the whole line is stored
  as no range.
- A note's text is optional and at most 2000 characters
  ([`annotations.ts`](../apps/web/src/server/review/annotations.ts)). The type,
  the marked words and a correction can say enough on their own. The server
  functions are `addNote`, `editNote` and `removeNote`. `editNote` changes the
  type, the text or the correction, and the anchor never moves.
- **Better wording.** The composer's second field starts as the marked words.
  Rewriting them proposes a correction of at most 600 characters, and the field
  shows the change as a word diff: added words green, removed words struck
  through. Left as is, the note proposes none. The notes panel shows a
  correction the same way, after "Better:", and its edit form changes it
  ([`Correction.tsx`](../apps/web/src/marks/Correction.tsx),
  [`wordDiff.ts`](../apps/web/src/lib/wordDiff.ts)). A retry of a note with a
  correction is scored against it; see [study-loop.md](study-loop.md).
- **Syllables.** A pronunciation note can split its words into syllables, typed
  with dashes (`li-brar-y`). Tapping a syllable chip marks it stressed. The
  server stores the parts joined by `·` with `ˈ` before the stressed part
  (`li·ˈbrar·y`), in a column of its own so the correction stays the scoring
  target. Changing the note to another type clears them. The notes panel, the
  deck, the card back and the Anki export show the stressed syllable in the note
  type's colour ([`Syllables.tsx`](../apps/web/src/marks/Syllables.tsx)).
- **Model recording.** In a note's edit form, its author can click **Record how
  to say it** and record the words as they should sound, up to 30 seconds. After
  a preview, **Keep recording** saves it at once, **Record again** replaces it
  and **Remove recording** deletes it. Both people play it from the note with
  **How to say it** ([`ModelTake.tsx`](../apps/web/src/marks/ModelTake.tsx)).
  `PUT /api/annotations/:id/model?durationMs=` takes the audio as the body, at
  most 3 MB, and `GET` on the same path plays it. `removeModelTake` deletes it.
- Both people see both people's notes. Only a note's author can edit or delete
  it, and **Delete** is in the edit form. Deleting a note deletes its card,
  takes, model recording and their audio.
- Every note creates one review card for the student. See
  [study-loop.md](study-loop.md).
- A note's `source` is `tutor` for typed notes and `auto` for a suggestion the
  tutor confirmed. A note names its author only when that is the student.

## Ink

**Draw** turns the pointer into a pen
([`createInk.ts`](../apps/web/src/marks/createInk.ts)). It is in the player on
the lesson page and above the words in the room. While drawing, the pen's tools
([`InkTools.tsx`](../apps/web/src/marks/InkTools.tsx)) take its place. A stroke
can circle a word, underline a syllable or link two words. The colour chips use
the note type colours, so a red circle means the same thing as a red note.

- A stroke anchors to the transcript word nearest its centre. Its points are
  stored in that word's line heights, measured from the word's top-left corner.
  When the text reflows on another screen, the stroke moves with its word and
  scales with the font.
- A stroke holds at most 2000 points, each at most 40 line heights from its word
  ([`ink.ts`](../apps/web/src/server/review/ink.ts)). Pressure is read from a
  pen only. A finger or mouse draws at an even width.
- **Erase** removes a stroke on tap. **Undo** removes your last stroke. Only a
  stroke's author can remove it.
- Both people see both people's strokes. The other person sees a new stroke the
  next time their review loads.
- The colours, **Erase** and **Undo** show only while drawing. The page does not
  scroll under the pen then. **Done** returns to scrolling and to selecting
  words for a note.

## Playback

The server function `review`
([`review.ts`](../apps/web/src/server/review/review.ts)) returns the transcript,
notes and the audio URL `/api/lessons/:id/audio`
([auth.md](auth.md#recording-audio)). The page downloads the recording once into
a blob and plays every clip from it, so clicking through lines makes no further
requests.

- **Clip window.** [`clip.ts`](../apps/web/src/lib/clip.ts) maps a line's
  `startMs` and `endMs` to audio time by subtracting `audioOffsetMs` and adds
  250 ms (`CLIP_PADDING_MS`) on each side. Whisper's word times can clip a soft
  onset or a trailing sound, so the padding keeps them inside the clip.
- **Stopping.** [`player.ts`](../apps/web/src/lib/player.ts) pauses at the end
  of a clip from both `timeupdate` and a `requestAnimationFrame` loop, because
  either can be delayed or suspended on its own.
- **Duration.** WebM from `MediaRecorder` has no duration in its header, so the
  player uses `audioDurationMs` from the session. When the browser reports a
  non-finite duration, the player seeks far past the end once to make it scan
  the file, with a 3 second timeout.
- **Whole recording.** The bar above the transcript
  ([`PlayerBar.tsx`](../apps/web/src/review/PlayerBar.tsx)) plays the recording
  on without stopping. It seeks, plays at 0.75×, 1× or 1.25×, and moves the
  current line to the one being spoken. Moving to another line stops that, and a
  **Follow** button then brings it back. The speed applies to clips as well.
- **Lines outside the recording.** If audio started late, the time button of an
  earlier line is disabled and reads "No audio for this line" on hover, instead
  of playing whatever is at second zero.

## Reading review

The **Reading** tab compares each reading on the agenda with what the student
said ([`ReadingPanel.tsx`](../apps/web/src/review/ReadingPanel.tsx),
[`reading.ts`](../apps/web/src/lib/reading.ts)). It aligns the passage's words
with the word alignment in [`align.ts`](../apps/web/src/lib/align.ts). Talk
before and after the reading costs nothing. The words it aligns against come
from one of two sources:

- **The recording**, when the lesson has an analysis with heard words
  ([scoring.md](scoring.md#heard-words)). The tab uses the words WhisperX heard
  within 1.5 seconds of the student's lines, or of every line when the student
  has none.
- **The transcript** of the student's lines, or of every line when the student
  has none. The tab uses it when no analysis has run, while the words load, and
  when they fail to load. The lines are Whisper's transcript of each person's
  track ([rooms.md](rooms.md#how-it-works)).

The passage reads as text. **What the marks mean** opens the legend. Each
sentence shows its marks, and choosing a sentence shows its actions:

- its words marked **misheard** (the source holds another word, shown on hover),
  **missed** (the source holds nothing for it), or, from the recording only,
  **unclear** (said as written, with an alignment score below
  `UNCLEAR_WORD_SCORE`, 0.35, in
  [`analysis.ts`](../apps/web/src/shared/analysis.ts));
- **Play**, which plays the recording over the sentence: from its first to its
  last heard word, or from the first to the last transcript line it was heard
  in;
- **Note**, which opens the composer on the line holding most of the sentence,
  anchored to those words, typed `pronunciation`, with the passage sentence as
  the better wording. The student's retry is scored against that sentence
  ([study-loop.md](study-loop.md));
- **Show line**, which moves the transcript to that line.

A note anchors where the transcript places the sentence, or else on the line
nearest the heard words. A sentence is placed only when at least one of its
words was heard as written.

Transcript marks compare text with the transcript, not with the sound. A
misheard mark can be a transcription error, so the tab asks the tutor to listen
before noting it. When under 30% of a passage's words were heard, the tab says
the passage was likely not read in this lesson and shows it plain.
