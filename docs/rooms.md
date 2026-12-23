# Lesson rooms

A lesson is held in the pair's room at `/room`, a call that runs on Cloudflare
RealtimeKit. The room records each person's audio as a separate track. Every
transcript line therefore belongs to the person whose track it came from. A pair
can also hold the lesson in Google Meet, where a notes bot listens, or in Zoom,
where the tutor's browser does (see
[Lessons in Google Meet or Zoom](#lessons-in-google-meet-or-zoom)).

`/room` opens on a start screen with one button, "Enter the room". A link under
it leads to `/room/link`, which takes a Meet or Zoom link. A pair has one open
call at a time. When the pair's open lesson is in Meet or Zoom, both people land
on its board instead.

`/room` is the same address for every lesson, so the tutor can send it once.
"Copy room link" copies it. A signed-out student who opens it signs in with
Google and comes back to it ([auth.md](auth.md#sign-in)). It opens the reader's
own room, so it is no use to anyone outside the pair. Someone outside the pair
joins through a guest link (see [Guests](#guests)).

`me` returns `roomOpen`, which is true while the pair has an open call. The
start screen and the lessons page read it again every 10 seconds, and their
button changes from opening the room to "Join the lesson". Nobody enters without
that click: it is the person's agreement to be recorded, and browsers play sound
only after one.

## How it works

1. **Entering.** `enterRoom` in
   [`rooms.ts`](../apps/web/src/server/lesson/rooms.ts) first refuses a person
   who has not read the room notice (see [auth.md](auth.md#room-notice)). It
   then looks for the pair's open call: a lesson with status `recording` and a
   `meeting_id` or a `meet_url`. An open Meet or Zoom lesson is refused
   with 409. When there is no open call, it starts a lesson (`startLesson`) and
   creates a RealtimeKit meeting for it. The second person to enter joins the
   same meeting. The tutor joins with the `group_call_host` preset and the
   student with `group_call_participant`.
2. **Recording.** Once someone is in the meeting, the page calls
   `startRoomRecording`. It starts two recordings. The track recording writes
   one file per person and its id goes in `lessons.recording_id`. The mixed
   recording writes everyone into one audio-only AAC file, and its id goes in
   `lessons.mix_recording_id`. RealtimeKit records only a live meeting, so the
   track recording cannot start before the meeting does. A second start finds
   the ids already set and stops its own duplicates. A start that fails is tried
   again every three seconds
   ([`recording.ts`](../apps/web/src/room/recording.ts)). **REC** shows once a
   start has held, and until then the page says that the lesson may not be
   recording.
3. **Ending.** The tutor ends the lesson with `endRoom`. A lesson with a track
   recording moves to `processing`. A lesson without one moves to `incomplete`.
   Both recordings are stopped, and a `collect-tracks` and a `collect-mix` job
   are queued.
4. **Collecting.** RealtimeKit uploads the files some time after the stop, so
   `collectTracks`
   ([`recordings.ts`](../apps/web/src/server/transcript/recordings.ts)) retries
   until the recording is `UPLOADED`. It copies each audio track to R2 at
   `lessons/{id}/tracks/{file}` and writes a `lesson_tracks` row with the
   speaker and the track's offset, counted from `lessons.started_at`. A track
   can start seconds after the recording does and after its speaker joins, and
   RealtimeKit does not say when. It ends when they leave or the recording
   stops, so its start is that moment less the track's length
   ([`webm.ts`](../apps/web/src/server/transcript/webm.ts)), and never before
   the recording's start or the join.
5. **Transcribing.** `queuePieces` in
   [`transcribe.ts`](../apps/web/src/server/transcript/transcribe.ts) cuts each
   track at WebM clusters and queues one `transcribe-piece` job per piece.
   Neighbouring pieces overlap, and each keeps only the words on its side of the
   seam, so a word at a cut is heard whole and kept once. Whisper
   (`@cf/openai/whisper-large-v3-turbo`) returns word times. A word's time in
   the lesson is the track offset plus the piece start plus the word time. The
   last piece to finish puts every word in time order, groups the words into
   lines per speaker, and replaces the lesson's lines, except those said before
   their speaker's track began. Notes and segments move to the new lines
   ([`reanchor.ts`](../apps/web/src/server/transcript/reanchor.ts)). The lesson
   then becomes `ready`.

When the recording fails or never uploads, the lesson becomes `ready` with the
lines it already had, which may be none.

## Playback

The player, clips and pronunciation scoring all need one file, and a Worker
cannot decode or mix Opus tracks. RealtimeKit's mixed recording is that file.
`collectMix` retries until it is `UPLOADED`, copies the `.m4a` to R2 at
`lessons/{id}/audio.m4a`, and sets `lessons.audio_key`. Line times count from
`lessons.started_at`, and `audio_offset_ms` is how long after it the mix
started. A mix that fails leaves the lesson with a transcript and no audio.

The mix costs RealtimeKit's audio-only export rate per recorded minute, beyond
the account's free minutes.

## The call on the page

[`call.ts`](../apps/web/src/room/call.ts) joins with RealtimeKit's core SDK, and
[`CallPanel.tsx`](../apps/web/src/room/CallPanel.tsx) draws the call: a tile for
each person, their sound, and the microphone and camera buttons.
[`people.ts`](../apps/web/src/room/people.ts) turns the SDK's events into the
list of people. While someone reconnects, the SDK lists them twice, and the page
shows only the new entry. Someone who closes the tab stays for about ten
seconds, the time the SDK gives them to come back.

## Session board

The room page shows the call small and the lesson's questions large
([`Board.tsx`](../apps/web/src/room/Board.tsx)). The questions are the lesson's
agenda items. Either person adds a question. The tutor can also pull one from
their question bank with `addBankQuestion`, which copies the prompt into a topic
item and keeps the bank id in `agenda_items.question_id`. Removing the bank
question clears that id and keeps the item. The same picker is on a planned
lesson ([lessons.md](lessons.md#planning-a-lesson)).

The tutor can add one of the student's due review cards the same way, with
`addCard`. The item's text is the line the note was made on, and
`agenda_items.card_id` holds the card. While a turn on it is open, both people
see that line and the card's prompt
([`Drill.tsx`](../apps/web/src/room/Drill.tsx)). Only the tutor gets the answer.
The server sends it to the student once the turn ends. The student's retry is
the turn's transcript, and the tutor grades it there, which reschedules the card
as a grade in the [study loop](study-loop.md) does.

A turn is one go at a question: a `turns` row with the item, who started it, and
its start and end times. Either person starts a turn on any item, in any order,
as often as they like. A lesson has at most one open turn. The partial unique
index `turns_one_open` holds that, and `startTurn` closes the open turn in the
same batch as it opens the next. `endTurn` closes it, and so does `endRoom`.
Turns exist only while the lesson is `recording`.

[`turns.ts`](../apps/web/src/server/lesson/turns.ts) owns the rules.
`sessionBoard` ([`board.ts`](../apps/web/src/server/lesson/board.ts)) returns
the agenda, the turns, the lines for the board, the last turn's card and, to the
tutor only, the bank and the due cards. After a change the page sends a
RealtimeKit broadcast of type `board` and the other person's page reloads the
board. A page also reloads every 15 seconds, in case a broadcast is lost. With
no broadcast channel, in a Meet or Zoom lesson or while the call is still
joining, it reloads every 3 seconds. The board also says whether the lesson has
ended. A page whose board says so moves to the lesson page, which opens on the
questions ([The review screen](lessons.md#the-review-screen)).

## Live lines

The board shows what each person says while they say it. Each browser hears its
own microphone ([`liveLines.ts`](../apps/web/src/room/liveLines.ts)). It cuts a
piece at a pause after 3 seconds, or at 20 seconds, and drops a piece with under
200 ms of voice. When the browser blocks the audio meter until a tap, it sends a
piece every 8 seconds instead. It posts each piece to `/api/lessons/:id/live`
with `agoMs`, the time since the piece began. The server times the piece from
its own clock, so the browser's clock does not matter. A guest's browser posts
to `/api/guest/live` instead, with its pass in the `X-Guest-Pass` header.

[`live.ts`](../apps/web/src/server/lesson/live.ts) sends the piece to Whisper
and saves its lines with ids that start with `live-`. The sender is the speaker,
and the times count from `lessons.started_at`. A piece is refused with 409 once
the room is closed, which stops that browser's capture, and with 503 when
Whisper is down. A piece with a bad guest pass is refused with 401. When the
tutor ends the lesson, their browser first sends what they said up to then, and
waits for it at most 10 seconds.

The board shows the lines said during the open turn, else during the last turn,
else the last six lines. A line belongs to the turn that holds its middle, so an
answer that starts just before the click stays whole. Whisper costs about
$0.0005 per minute of speech.

When the room ends, the transcript of the recorded tracks replaces the live
lines and moves their notes, segments and ink. A mark added while that happens
moves too: the swap refuses to run with a mark it has not read, and reads them
again. Live lines, recorded lines and turns all count from `lessons.started_at`,
so a line stays with its turn. A live line said before its speaker's track began
is in no recording, so it stays in the transcript. When the track began during a
line, only the words before the first recorded one stay. A track's offset can be
about a second late, so a line just before it is dropped when the recording
holds most of its words within two seconds of it. When every recorded track is
silent, all the live lines stay.

## Reviewing an answer

The board is also where the pair reviews an answer. Both people mark the shown
lines the way they mark a transcript: select words to add a note or a better
phrase, or draw ink over them. `sessionBoard` returns only the marks on what the
board shows, so the marks of one answer leave it when the next question starts.

**Try again** starts another turn on the question just answered, and so does
**Again** in the question list. The board then shows the new take large with up
to three earlier takes beside it, newest first, or below it on a narrow screen.
An earlier take keeps its notes in view but takes no new marks, and its ink and
rubric stay off the board.

When a turn on a bank question closes, `startTurn`, `endTurn` or `endRoom` tags
its lines as an answer segment to that question (`tagAnswer` in
[`interview.ts`](../apps/web/src/server/review/interview.ts)). The board returns
the segment shown as `answer`, and the tutor rates it with the rubric there. A
free topic has no bank question, so its turn stays untagged. A turn whose lines
overlap a segment the tutor already tagged by hand is skipped.

The tag covers the lines saved when the turn closes. A live piece that arrives
after the close falls outside the segment. The recorded transcript replaces the
live lines when the room ends and moves the segment with them.

## Lessons in Google Meet or Zoom

`startCall` in [`calls.ts`](../apps/web/src/server/lesson/calls.ts) takes a link
that [`callLink.ts`](../apps/web/src/shared/callLink.ts) knows: a Meet link of
the form `https://meet.google.com/abc-defg-hij`, or a Zoom meeting or personal
link. It refuses with 409 while a video room is open. Otherwise it starts a
lesson, or reuses the pair's lesson already open in a call so starting again is
safe, and stores the link in `lessons.meet_url`. The live lines are the whole
transcript of such a lesson, so `endLinkedLesson` marks it `ready` at once.

To read along during the call, people turn on the captions of Meet or Zoom, as
the start page suggests. Verbatim does not read those captions. Our page cannot
see into a Zoom tab. Meet's captions carry no word times and can be read only
through markup that Google changes, while the pieces give the same words with
times.

### Google Meet

`startCall` asks the bot service to join, and `endLinkedLesson` tells it to
leave:

| Call                       | Body                            | When                 |
| -------------------------- | ------------------------------- | -------------------- |
| `POST {BOT_URL}calls`      | `{ lessonId, meetUrl, origin }` | The bot is sent.     |
| `DELETE {BOT_URL}calls/ID` | none                            | The lesson is ended. |

The bot asks to join as "Verbatim notes", and someone in the call admits it. It
cuts each person's audio into pieces and posts them back to the Worker
([meet bot](meet-bot.md)):

| Endpoint                                              | Body           |
| ----------------------------------------------------- | -------------- |
| `POST /api/bot/lessons/:id/pieces?speaker=NAME&agoMs` | The raw audio. |
| `POST /api/bot/lessons/:id/left`                      | none           |

Both directions carry `authorization: Bearer {BOT_SECRET}`. A piece goes through
the same Whisper path as a live piece. Its speaker is the person whose name
matches the Meet name, in full or by first name when only one person fits. A
name that fits nobody stays a label on the line. A piece or `left` for a lesson
that is no longer recording is refused with 409.

In a Meet lesson the page shows only the board, an "Open Meet" link and, to the
tutor, "End lesson", which asks first as in every room. When the call empties or
someone removes the bot, the bot posts `left`, which ends the lesson too.

### Zoom

No bot joins a Zoom call. Zoom's web client does not admit one, its Meeting SDK
[does not support bots](https://developers.zoom.us/docs/meeting-sdk/web/), and
its realtime media streams are a paid product. The tutor's browser listens
instead ([`capture.ts`](../apps/web/src/room/capture.ts)):

- The tutor opens the call in a browser tab and shares that tab, with its audio,
  with the lesson page. The shared audio is the student's voice, and the tutor's
  microphone is the tutor's.
- Each goes to `POST /api/lessons/:id/live` as in our room. `voice=partner`
  marks the shared audio, and only the tutor may send it.
- Browsers slow the timers of a page nobody looks at, so a worker keeps the time
  ([`ticker.worker.ts`](../apps/web/src/room/ticker.worker.ts)).
- "End lesson" sends what was said up to then before it ends the lesson.

A phone's browser cannot share a tab, so there the page asks the tutor to use a
computer.

The page has to stay open, and a reload stops the sharing until the tutor shares
again. Muting in Zoom does not mute the microphone here. With loudspeakers the
microphone also hears the student, so the tutor should wear headphones. Everyone
on the student's side of the call counts as the student.

## Speakers

A track carries the RealtimeKit participant's custom id. For the tutor and the
student it is the Verbatim user id, and for a guest it is the id of their
`guests` row. A track whose id matches none of them gets no speaker.

## Guests

A person without an account joins a room through a guest link,
`/guest/<guest_code>`. The tutor copies it with "Copy guest link" while the room
is open. The code is made on the first copy and stays the same for that lesson.
A Meet lesson has no guest link, since Meet admits its own guests.

The guest reads the room notice, types a name and joins. `joinAsGuest` in
[`guests.ts`](../apps/web/src/server/lesson/guests.ts) stores the name in
`guests`, adds the person to the meeting and returns a signed pass
([auth.md](auth.md#guest-pass)). The tab keeps the pass, so a guest who reloads
gives a name again and stays the same speaker. A lesson takes 8 guests.

A guest sees the call, the question on now, and **REC** once the recording has
started. Only the pair's pages start it, so nothing records a guest who joins
before them. The transcript, the notes and the question list stay with the pair,
and a question that comes from a review card is not shown. The page follows the
current question the way the session board follows its changes.

Guests are recorded and transcribed like the pair, under the name they typed.
The link stops working when the lesson ends. There is no other way to revoke it.

## Configuration

The account and RealtimeKit app ids are constants in
[`realtime.ts`](../apps/web/src/server/lesson/realtime.ts). The Worker secret
`RTK_API_TOKEN` is an API token scoped to RealtimeKit alone
([deploy](deploy.md#secrets)). Without it, entering a room answers 409.

`BOT_URL` is the bot service's base address, ending in `/`, and `BOT_SECRET` is
the secret both sides share. Without them, sending the bot answers 503.
