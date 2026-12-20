# Lesson rooms

A lesson is held in the pair's room at `/room`, a call that runs on Cloudflare
RealtimeKit. The room records each person's audio as a separate track. Every
transcript line therefore belongs to the person whose track it came from.

## How it works

1. **Entering.** `enterRoom` in [`rooms.ts`](../apps/web/src/server/rooms.ts)
   first refuses a person who has not read the room notice (see
   [auth.md](auth.md#room-notice)). It then looks for the pair's open room
   lesson: status `recording` with a `meeting_id`. When there is none, it starts
   a lesson (`startLesson`) and creates a RealtimeKit meeting for it. The second
   person to enter joins the same meeting. The tutor joins with the
   `group_call_host` preset and the student with `group_call_participant`.
2. **Recording.** Once someone is in the meeting, the page calls
   `startRoomRecording`. It starts a track recording and stores its id in
   `lessons.recording_id`. RealtimeKit records only a live meeting, so the
   recording cannot start before the meeting does. A second start finds the id
   already set and stops its own duplicate.
3. **Ending.** Either person ends the lesson with `endRoom`. A lesson with a
   recording moves to `processing`. A lesson without one moves to `incomplete`.
   The recording is stopped and a `collect-tracks` job is queued.
4. **Collecting.** RealtimeKit uploads the files some time after the stop, so
   `collectTracks` retries until the recording is `UPLOADED`. It copies each
   audio track to R2 at `lessons/{id}/tracks/{file}` and writes a
   `lesson_tracks` row with the speaker and the track's offset. The offset is
   the time from the start of the recording to when that person joined.
5. **Transcribing.** `queuePieces` in
   [`transcribe.ts`](../apps/web/src/server/transcribe.ts) cuts each track at
   WebM clusters and queues one `transcribe-piece` job per piece. Whisper
   (`@cf/openai/whisper-large-v3-turbo`) returns word times. A word's time in
   the lesson is the track offset plus the piece start plus the word time. The
   last piece to finish puts every word in time order, groups the words into
   lines per speaker, and replaces the lesson's lines. Notes and segments move
   to the new lines ([`reanchor.ts`](../apps/web/src/server/reanchor.ts)). The
   lesson then becomes `ready`.

When the recording fails or never uploads, the lesson becomes `ready` with the
lines it already had, which may be none.

## Speakers

A track carries the RealtimeKit participant's custom id, which is the Verbatim
user id. A track whose id matches neither member of the pair gets no speaker.
Only the tutor and the student are added to a meeting, so a third person cannot
join a room.

## Configuration

The account and RealtimeKit app ids are constants in
[`realtime.ts`](../apps/web/src/server/realtime.ts). The Worker secret
`RTK_API_TOKEN` is an API token scoped to RealtimeKit alone
([deploy](deploy.md#secrets)). Without it, entering a room answers 409.
