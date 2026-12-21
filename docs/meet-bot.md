# The Meet notes bot

`apps/bot` is the service that sits in a Google Meet call for a lesson and sends
what it hears to the Worker. The Worker side of the exchange is in
[rooms](rooms.md#lessons-in-google-meet). The bot runs on a host of its own,
since it drives a real Chrome for each call.

## How a call runs

[`server.ts`](../apps/bot/src/server.ts) takes `POST /calls` and
`DELETE /calls/ID` from the Worker. It checks the Bearer secret, the lesson id,
the Meet link and the callback origin, which must be in `BOT_ORIGINS`, so the
secret is never sent to an origin the bot does not know. A lesson has one call
at a time. Sending the bot again while it is in the call does nothing.

[`call.ts`](../apps/bot/src/call.ts) runs one call:

1. [`sound.ts`](../apps/bot/src/sound.ts) starts a PulseAudio server for the
   call, with one null sink as its only output device.
2. [`chrome.ts`](../apps/bot/src/chrome.ts) copies the signed-in profile to a
   temporary folder and starts Chrome on it with a window, playing into that
   sink. Meet refuses headless browsers and guests without an account. Without
   `DISPLAY`, the bot starts Xvfb on `:99`.
3. [`join.ts`](../apps/bot/src/join.ts) opens the link in English, joins without
   a camera or microphone and asks to be admitted. It asks again up to 10 times,
   waiting 3 minutes each time. A bot that is never admitted only logs it. The
   lesson stays open. When Meet still lists the bot's account in the call, as
   after a crash, the bot presses "Switch here" and takes that seat without a
   knock.
4. Once in the call, `sound.ts` records the sink's monitor with `parec` as 16
   kHz mono 16-bit samples.
5. Every 250 ms the bot reads which participant tiles show speech, through
   [`meet.ts`](../apps/bot/src/meet.ts). Every selector for Meet's page lives in
   that file.
6. [`chunker.ts`](../apps/bot/src/chunker.ts) cuts the stream into pieces at
   pauses. A piece ends after 1.2 s of silence once it holds 3 s of voice, or
   after 8 s of silence, and never runs past 20 s, so its WAV stays under the
   Worker's 1 MB limit. A piece takes the name of the first person who speaks
   alone on screen while it plays. Another person speaking alone starts a new
   piece. A piece with less than 200 ms of voice is dropped.
7. Each piece goes to `pieces` as a WAV with the speaker's Meet name and how
   long ago it started. A piece that started more than a minute ago is dropped,
   since the Worker would place it wrong. A 409 means the lesson ended, and the
   bot leaves.

The bot leaves on its own when nobody else has been in the call for a minute,
when nobody has spoken for 10 minutes, when it is removed from the call, or
after 4 hours. It then sends what it still holds and posts `left`. When the
Worker ends the lesson with `DELETE`, the bot leaves without posting `left`.

### Why the audio comes from PulseAudio

Meet plays the call through Web Audio and keeps it out of the page's reach. A
script in the page sees the remote tracks, but they read as silence. Chrome also
decodes the call only while it has an output device to play it to, and a server
host has none. So the bot gives Chrome a device and records what plays on it.
Each call has its own PulseAudio server, so two calls on one host never hear
each other. The speaker names still come from the page.

## The bot's Google account

The bot signs in as its own Google account, named "Verbatim notes", since Meet
shows that name in the call. Make its profile once on a machine with a screen:

```sh
google-chrome --user-data-dir="$HOME/.local/share/verbatim-bot/profile" \
  --password-store=basic --no-first-run https://accounts.google.com
```

Sign in, then close Chrome. Copy the folder to the bot host. The basic password
store keeps the cookies readable on a host without a keyring. Each call works on
a copy, so a call never changes the saved profile.

## Running it

| Variable      | Meaning                                                                  |
| ------------- | ------------------------------------------------------------------------ |
| `BOT_SECRET`  | The secret shared with the Worker, at least 32 characters.               |
| `BOT_PROFILE` | The signed-in profile folder.                                            |
| `BOT_ORIGINS` | Comma-separated Worker origins. `https://verbatim.rising.sh` by default. |
| `PORT`        | The port to listen on. 8787 by default.                                  |
| `CHROME`      | The Chrome binary. `google-chrome` by default.                           |

```sh
cd apps/bot
bun --env-file=.env src/main.ts
```

The host needs `google-chrome`, `pulseaudio` and `pulseaudio-utils` (for
`parec`) and, without a display, `Xvfb`. No PulseAudio daemon has to run: the
bot starts one per call. The Worker reaches the bot at `BOT_URL`
([deploy](deploy.md#secrets)), so put the service behind HTTPS.

## Testing in a real call

A second Chrome on the same profile can stand in for a speaker. Start it with
`--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-audio-capture=speech.wav`
and join through "Other ways to join", then "Join here too", so it gets a tile
of its own. Join it after the bot. A session that is already in the call when
the bot arrives gets moved out by "Switch here".
