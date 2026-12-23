# Pronunciation scorer

A [Modal](https://modal.com) app that grades a take, sound by sound, against the
words it should say. [Take scoring](../../docs/scoring.md#take-scoring) explains
how Verbatim uses it.

| File         | Holds                                                                                                    |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `scorer.py`  | The grading: words to sounds, sounds to grades, grades to a report. It needs only numpy and `espeak-ng`. |
| `service.py` | The Modal app: decodes the audio, runs the model and answers `POST /score`.                              |
| `uv.lock`    | The pinned packages. `uv_sync` installs them in the container.                                           |

## Request

`POST /score` takes multipart `file` (any audio ffmpeg reads) and `text` (at
most 600 characters). Modal checks `Modal-Key` and `Modal-Secret` before a
container starts.

```json
{
  "score": 86.4,
  "misses": [
    { "word": "river", "expected": "v", "heard": "b", "confidence": 0.9994 }
  ]
}
```

`heard` is null when the sound was left out. The surest miss comes first. The
answer is 422 with a `detail` to show the student when the audio cannot be read
or does not sound like the text.

## How it grades

1. `espeak-ng` turns the text into US English sounds.
2. [`facebook/wav2vec2-lv-60-espeak-cv-ft`](https://huggingface.co/facebook/wav2vec2-lv-60-espeak-cv-ft)
   (Apache-2.0) gives the probability of every sound in each 20 ms of audio.
3. For each expected sound, the grade is the probability of the whole sentence
   as expected, against the same sentence with that sound replaced or left out
   ([arXiv 2507.16838](https://arxiv.org/abs/2507.16838)).

The score is the mean of the marks each sound earns. On speechocean762 the takes
its raters gave 10 out of 10 get a median of 97, and those they gave 5 or less
get 64. Its speakers are Mandarin speakers; no other accent has been measured.

A miss is a hint, not a verdict. The bar for one marks half of the words the
raters marked down, and one in twelve of the words they gave full marks. It
finds a wrong consonant far more often than a wrong vowel: "ship" said as
"sheep" lowers the score but is seldom named.

A dropped r, a tapped t and the weak vowels of words such as "the" are not
mistakes. `ALSO_RIGHT` and `WEAK` in `scorer.py` list them.

## Work on it

`bun run check` at the root lints and tests it. The tests need no model. The one
that reads text needs `espeak-ng` and is skipped without it; CI has it.

A push to `master` deploys it ([deploy](../../docs/deploy.md)). Do not deploy it
by hand.
