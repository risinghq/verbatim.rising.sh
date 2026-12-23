# Sign-in, pairing and access

## Sign-in

```text
GET  /auth/google            redirect to Google
GET  /auth/google/callback   back from Google, starts a session
POST /logout                 ends every session of the user
```

The site asks who is signed in with the server function `me`, which returns null
for a visitor. `me` and the other account functions on this page are in
[`data/account.ts`](../apps/web/src/data/account.ts).

Google is the only provider
([`routes/auth/google/`](../apps/web/src/routes/auth/google),
[`google.ts`](../apps/web/src/server/people/google.ts)). `/auth/google` stores
the OAuth state, the PKCE verifier and the page to return to in a 10-minute
`verbatim_google` cookie and redirects to Google. The callback checks the state,
exchanges the code, and accepts the ID token only when its audience, issuer and
expiry are valid and the email is verified. The first sign-in creates the user
with the Google name; the email is stored lowercased. Every sign-in stores the
Google photo's address (https only), and none overwrites the name, which the
user can change.

A visitor who opens a page signs in and comes back to that page. The sign-in
link carries its path as `/auth/google?next=PATH`. `returnPath`
([`return-path.ts`](../apps/web/src/server/people/return-path.ts)) accepts only
a path on this site outside `/auth`, and uses `/` for anything else. A failed
sign-in goes back to the same page with `login=failed` in the query.

The session is the `verbatim_session` cookie: `httpOnly`, `Secure`,
`SameSite=Lax`, 30 days. Its value is the user id, a session version and the
expiry, signed with HMAC-SHA256 under `SESSION_SECRET`
([`session.ts`](../apps/web/src/server/people/session.ts)). A cookie whose
signature, expiry or version does not match is refused with 401.

Signing out bumps the user's session version, so every cookie the user holds, in
every browser, stops working. Rotating `SESSION_SECRET` signs out everyone.

The OAuth client and the secrets are set up in [deploy.md](deploy.md).

## Roles and pairing

| Server function       | Result                                 |
| --------------------- | -------------------------------------- |
| `setRole(role)`       | Sets `tutor` or `student`, once.       |
| `createInvite()`      | `{ code }`, the user's invite code.    |
| `previewInvite(code)` | `{ inviter, role }`, before accepting. |
| `acceptInvite(code)`  | Pairs the user with the code's owner.  |

[`pairing.ts`](../apps/web/src/server/people/pairing.ts) holds the rules:

- A second role change is refused with 409.
- An invite code is six characters from an alphabet without look-alikes (no `I`,
  `O`, `0` or `1`). Asking again returns the same code, and two first requests
  at once both get the stored one. Entering a code ignores case and surrounding
  spaces. Pairing clears the code.
- A pair is exactly one tutor and one student. Redeeming your own code, a used
  code, or a code of the same role is refused. A user without a role takes the
  role opposite the code's owner; the preview's `role` says which.

The site shares an invite as `/join/CODE`. The client keeps the code in
`sessionStorage` across the Google sign-in and offers to accept it on the next
screen ([`invite.ts`](../apps/web/src/lib/invite.ts)). A person who already has
a partner is not asked again. The link takes them to `/room` when the pair's
lesson is open there, and to `/` when it is not.

## Profile, partner and account

| Server function          | Result                                    |
| ------------------------ | ----------------------------------------- |
| `rename(name)`           | Renames the user.                         |
| `leavePartner()`         | Ends the pairing for both people.         |
| `deleteAccount(confirm)` | Deletes the account and ends the session. |

The name and the partner are on `/settings`. The download and the deletion are
on `/settings/data`. `GET /api/me/export` downloads the user's data as a JSON
attachment.

A name is trimmed, cannot be empty and holds at most 80 characters
([`users.ts`](../apps/web/src/server/people/users.ts)). It is the name the
partner sees in the room and on each transcript line. The speaker of a line
comes from the room track it was heard on, not from the name.

Leaving ([`pairing.ts`](../apps/web/src/server/people/pairing.ts)) clears
`partner_id` on both users and keeps both roles. The pair's planned lessons are
deleted with their practice takes. Recorded lessons stay readable to both and
become read-only (see `liveLesson` below). Either person can pair again through
a new invite.

The export ([`account.ts`](../apps/web/src/server/people/account.ts)) holds the
account, every lesson the user is a member of with its agenda, lines and notes,
the user's cards, and the user's practice and retry takes with their scores. It
holds no audio and no ink strokes, which are point lists that only make sense
drawn over the transcript.

Deleting needs `confirm` equal to the user's email, ignoring case and
surrounding spaces; anything else gets 400. Deletion leaves the partner first,
then deletes the user's cards, retries, practice takes and model recordings,
with their R2 objects. The `users` row stays as a stand-in: its name becomes
"Former tutor" or "Former student", its email `deleted-<id>@deleted.invalid`,
its photo and invite code are cleared, `deleted_at` is set and the session
version is bumped. Lessons stay with the partner and show the stand-in name,
with the user's notes and ink strokes. A lesson whose other member was already
deleted is deleted whole, with its recordings. The same Google account can sign
up again as a new user.

## Setup pages

A signed-in user without a partner and without lessons sees only the setup
pages, one question or task each, each at its own address so Back works
([`setup/`](../apps/web/src/setup)):

| Page            | Asks or does                                    |
| --------------- | ----------------------------------------------- |
| `/setup`        | Whether the user has an invite code.            |
| `/setup/code`   | The code, then pairs.                           |
| `/setup/role`   | Tutor or student, for the user who invites.     |
| `/setup/invite` | The invite link and code; moves on once paired. |

An address the user is already past resolves to the next page: a user with a
role asking for `/setup` lands on `/setup/invite`, and a paired user asking for
a setup page lands on the home page. A pending `/join/CODE` shows the accept
page instead of these. After setup, the home page shows the one step still
missing before a first recorded lesson. A user who left a partner keeps the home
page and its past lessons; it offers `/setup` to find a new one.

## Room notice

Every lesson records, so starting one is the person's agreement. Until a person
has seen the notice, `/room` and `/room/link` say that Verbatim transcribes each
lesson and which lessons it also records for both people to keep. Entering the
room and sending the notes bot both pass `acceptsNotice`. `agreeToRecording`
([`users.ts`](../apps/web/src/server/people/users.ts)) refuses with 409 a person
whose `room_notice_at` is null unless that flag is set, and on the first start
stores the time. `me` returns `seenRoomNotice`, and the notice stays hidden
after that. The page shows a REC mark while the lesson records.

The notice belongs to the person, not the pair, so leaving a partner keeps it. A
person who no longer wants to be recorded stops entering the room.

A guest has no account to store the time on, so the guest page shows the notice
before every join, and joining is the agreement.

## Guest pass

A guest of a [lesson room](rooms.md#guests) has no session. Joining returns a
pass, `<guest id>.<signature>`, signed with `SESSION_SECRET`. The browser keeps
it in `sessionStorage`. It opens three things and no others: joining the same
lesson again as the same guest, reading the current question, and posting live
audio while the room is open. The link's secret is `lessons.guest_code`, which
only the lesson's tutor can read.

## Who can read and write what

Anyone can call a server function or an endpoint directly, so each one finds the
caller with a helper from
[`context.ts`](../apps/web/src/server/people/context.ts) and validates its
arguments with zod. Each one that touches a lesson then checks the user against
it with a helper from [`access.ts`](../apps/web/src/server/people/access.ts).
The guest functions are the exception: they find the caller by the link's code
or the [guest pass](#guest-pass).

| Helper         | Rule                                                      | Refusal                     |
| -------------- | --------------------------------------------------------- | --------------------------- |
| `isMember`     | The user is the lesson's `tutorId` or `studentId`.        | none                        |
| `ownLesson`    | The lesson exists and the user is a member.               | 404 unknown, 403 not member |
| `liveLesson`   | `ownLesson`, and the other member is the user's partner.  | 403                         |
| `tutorLesson`  | `liveLesson`, and the user is the lesson's tutor.         | 403                         |
| `requireTutor` | The user's role is `tutor`, for content outside a lesson. | 403                         |
| `ownCard`      | The review card exists and its lesson passes `ownLesson`. | 404 unknown card            |

A lesson from a past partnership is read-only: titles, agendas, notes, interview
segments and analysis go through `liveLesson` or `tutorLesson`. The student's
own study still goes through `ownLesson`: grading cards, retries and practice
takes. Capture does too, so a pairing that ends during a call keeps its
recording.

Both members can read everything in a lesson. Both can write notes, and a note
can be edited or deleted only by its author. Only the lesson's tutor can tag
interview segments, write rubrics, or run and review the lesson analysis. A
retry take or a practice take can be deleted only by whoever recorded it, and a
note's model recording can be saved or deleted only by the note's author.

The question bank is outside any lesson. `questions` needs only a signed-in
user, so a student reads the whole bank. Writing a question calls
`requireTutor`.

The web UI hides controls the Worker would refuse. The Worker's check is the
rule.

## Recording audio

Recordings live in the R2 bucket bound as `AUDIO` and have no public URL. Four
routes stream them after the membership check:

```text
GET /api/lessons/<lessonId>/audio
GET /api/retries/<retryId>/audio
GET /api/annotations/<annotationId>/model
GET /api/practice/<takeId>/audio
```

All go through `serveObject` in
[`storage.ts`](../apps/web/src/server/storage.ts), which answers `Range`
requests with 206, sends an `ETag`, and answers a matching conditional request
with 304. A retry is checked through its review card, a model recording through
its note's lesson, and a practice take through its agenda item's lesson.

| Status | Cause                                       |
| ------ | ------------------------------------------- |
| 401    | Not signed in.                              |
| 403    | Signed in, but not a member of the lesson.  |
| 404    | Unknown id, or the lesson has no recording. |

A lesson recording is sent with `Cache-Control: private, no-cache`, because a
new upload replaces it under the same URL. A retry take never changes and is
sent with `private, max-age=3600`. A model recording's URL carries its take id,
which changes when it is re-recorded, so it is sent with
`private, max-age=86400, immutable`. A practice take never changes and is sent
with the same header.

The words an analysis heard ([scoring.md](scoring.md#heard-words)) are served
the same way, to either member of the run's lesson:

```text
GET /api/runs/<runId>/words
```

A run's words never change, so they are sent with
`private, max-age=86400, immutable`. They get 404 when the run has no words,
including after a new recording replaced the one they were heard in.

## Replicate's routes

`/scoring/audio` and `/scoring/whisperx` are called by Replicate, not by a
signed-in user. Their authorization is in
[scoring.md](scoring.md#worker-authorization).
