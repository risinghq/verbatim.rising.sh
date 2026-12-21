# Verbatim manual

1. [Development](development.md): run the Worker and site locally, scripts and
   tests.
2. [Deploy](deploy.md): create the Cloudflare resources, secrets and the Google
   OAuth client.
3. [Architecture](architecture.md): the packages, the request path, the Worker
   modules and the data model.
4. [Lesson rooms](rooms.md): the call a lesson is held in, its per-person
   recording, and how each track becomes the transcript.
5. [The Meet notes bot](meet-bot.md): the service that joins a Meet call, cuts
   its audio by speaker and sends it to the Worker.
6. [Sign-in, pairing and access](auth.md): roles, the room notice, who can read
   and write what, and how recordings are served.
7. [Reviewing a lesson](lessons.md): planning a lesson, search, the transcript,
   playback, notes and reading review.
8. [The study loop](study-loop.md): the review queue, SM-2 scheduling, retry
   recordings and trends.
9. [Mock-interview coaching](interview.md): the question bank, tagged answers
   and rubric feedback.
10. [Pronunciation scoring](scoring.md): the optional WhisperX and OpenPronounce
    services, how drafts are chosen, and how they are authorized.
