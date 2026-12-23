"""Grades each sound of a take against the words it should say.

An open phone recognizer (wav2vec 2.0 with a CTC head) gives, for each 20 ms,
how likely every sound is. For each expected sound, the grade is the probability
of the expected sentence against the same sentence with that one sound replaced
or left out. No step has to decide first where a sound starts or ends, which is
where graders fail on learners. The method is alignment-free Goodness of
Pronunciation (arXiv 2507.16838).
"""

import re
import subprocess
from dataclasses import dataclass

import numpy as np

# Sounds an English listener takes as one, by the recognizer's own symbols. The first names the group.
GROUPS = [
    "ɑː ɑ ɔ ɔː oː ɒ", "æ", "ə ʌ ɐ", "aʊ", "aɪ", "b", "tʃ", "d", "ð", "ɛ", "ɚ ɜː", "eɪ", "f",
    "ɡ", "h", "ɪ ᵻ", "i iː", "dʒ", "k", "l", "m", "n", "ŋ", "oʊ", "ɔɪ", "p", "ɹ", "s", "ʃ",
    "t", "ɾ", "θ", "ʊ", "u uː", "v", "w", "j", "z", "ʒ",
    "ɑːɹ", "ɔːɹ oːɹ", "ɛɹ", "ɪɹ", "ʊɹ", "aɪɚ", "aɪə", "iə", "əl",
]  # fmt: skip
NAMES = [group.split()[0] for group in GROUPS]
INDEX = {symbol: i for i, group in enumerate(GROUPS) for symbol in group.split()}
VOWELS = {i for i, name in enumerate(NAMES) if name[0] in "ɑæəaɛɚeɪioɔʊu"}

# Speakers weaken the vowel of these words, so no single vowel is the right one.
WEAK = set(
    "a an and are as at be been but by can could do does for from had has have he her him his i is it "
    "me my of on or our shall she should so some than that the their them there these they to us was we "
    "were what when who will with would you your".split()
)
# What else counts as said right: a tapped t or d, a dropped r, and the other ways to say a vowel pair.
ALSO_RIGHT = {
    "t": "ɾ", "d": "ɾ", "ɚ": "ə", "ɑːɹ": "ɑː", "ɔːɹ": "ɑː oʊ", "ɛɹ": "ɛ eɪ", "ɪɹ": "ɪ iː iə",
    "ʊɹ": "ʊ uː ɔːɹ", "aɪɚ": "aɪ aɪə", "aɪə": "aɪ aɪɚ", "iə": "ɪ iː ɪɹ ə", "əl": "l",
}  # fmt: skip
RIGHT = [[INDEX[symbol] for symbol in f"{name} {ALSO_RIGHT.get(name, '')}".split()] for name in NAMES]


@dataclass
class Sound:
    word: int
    expected: int
    heard: int | None
    """The likeliest sound in its place, or None when leaving it out fits best."""
    grade: float
    """How likely the expected sound is against every other reading, from 0 to 1."""


# Below this grade a sound counts as missed. On speechocean762 it marks one word in ten,
# and half of the words that its raters marked down. A higher bar marks many good words.
MISSED = 0.003


def words_of(text: str) -> list[str]:
    return re.findall(r"[^\W_]+(?:['’][^\W_]+)*", text)


def sounds_of(words: list[str]) -> list[tuple[int, int]]:
    """Each expected sound as (word position, group), in US English."""
    # A word on its own line keeps espeak from joining it to the next.
    spoken = subprocess.run(
        ["espeak-ng", "-q", "--ipa", "--sep= ", "-v", "en-us", "--stdin", "-b", "1", "-l", "0"],
        input="\n\n".join(words),
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    lines = [line for line in spoken.splitlines() if line.strip()]
    if len(lines) != len(words):
        lines = [_speak(word) for word in words]
    return [
        (position, INDEX[symbol])
        for position, line in enumerate(lines)
        for symbol in re.sub(r"[ˈˌ]|\([a-z-]+\)", "", line).split()
        if symbol in INDEX
    ]


def _speak(word: str) -> str:
    command = ["espeak-ng", "-q", "--ipa", "--sep= ", "-v", "en-us", "--", word]
    return subprocess.run(command, capture_output=True, text=True, check=True).stdout.replace("\n", " ")


def group_probabilities(log_probs: np.ndarray, vocabulary: dict[str, int], blank: int) -> np.ndarray:
    """Frames by (blank, then each group), in log. Symbols of other languages are left out."""
    probs = np.exp(log_probs)
    columns = [probs[:, blank]]
    for group in GROUPS:
        ids = [vocabulary[symbol] for symbol in group.split() if symbol in vocabulary]
        columns.append(probs[:, ids].sum(axis=1))
    return np.log(np.maximum(np.stack(columns, axis=1), 1e-8))


def grade(emissions: np.ndarray, sounds: list[tuple[int, int]]) -> list[Sound]:
    """Grades every sound in one forward and one backward pass over the take."""
    frames, count = len(emissions), len(sounds)
    if count == 0 or frames < count:
        return []
    blank, phones = emissions[:, 0], emissions[:, 1:]
    seq = np.array([group for _, group in sounds])
    said = phones[:, seq]
    never = -np.inf
    # A sound may follow itself only across a blank, so equal neighbours cannot touch.
    touch = np.where(seq[1:] != seq[:-1], 0.0, never)

    # ahead[t]: everything up to frame t, ending in the blank before sound k, or in sound k.
    ahead_blank = np.full((frames, count + 1), never)
    ahead_sound = np.full((frames, count), never)
    ahead_blank[0, 0], ahead_sound[0, 0] = blank[0], said[0, 0]
    # behind[t]: everything from frame t on, starting in the blank after sound k-1, or in sound k.
    behind_blank = np.full((frames + 1, count + 1), never)
    behind_sound = np.full((frames + 1, count), never)
    behind_blank[-2, count], behind_sound[-2, count - 1] = blank[-1], said[-1, -1]
    behind_blank[-2, count - 1] = never
    with np.errstate(divide="ignore", invalid="ignore"):
        for t in range(1, frames):
            b, s = ahead_blank[t - 1], ahead_sound[t - 1]
            ahead_blank[t] = b
            ahead_blank[t, 1:] = np.logaddexp(b[1:], s)
            ahead_blank[t] += blank[t]
            enter = b[:-1].copy()
            enter[1:] = np.logaddexp(enter[1:], s[:-1] + touch)
            ahead_sound[t] = np.logaddexp(s, enter) + said[t]
        for t in range(frames - 2, -1, -1):
            b, s = behind_blank[t + 1], behind_sound[t + 1]
            behind_blank[t] = b
            behind_blank[t, :-1] = np.logaddexp(b[:-1], s)
            behind_blank[t] += blank[t]
            leave = np.logaddexp(s, b[1:])
            leave[:-1] = np.logaddexp(leave[:-1], s[1:] + touch)
            behind_sound[t] = leave + said[t]

        options = phones.shape[1]
        symbols = np.arange(options)
        after_same = np.where(symbols[None] == np.r_[-1, seq[:-1]][:, None], never, 0.0)
        before_same = np.where(symbols[None] == np.r_[seq[1:], -1][:, None], never, 0.0)
        # inside[k, v]: the sentence so far, with sound k replaced by v and v sounding now.
        inside = np.full((count, options), never)
        total = np.full((count, options), never)
        skipped = np.full(count, never)
        # A sentence may start with its first sound, or with its second when the first is left out.
        inside[0] = phones[0]
        if count > 1:
            skipped[0] = behind_sound[0, 1]
        same_around = np.where(np.r_[-1, seq[:-1]] == np.r_[seq[1:], -2], never, 0.0)
        for t in range(frames):
            if t > 0:
                b, s = ahead_blank[t - 1, :-1], np.r_[never, ahead_sound[t - 1, :-1]]
                enter = np.logaddexp(b[:, None], s[:, None] + after_same)
                inside = np.logaddexp(inside, enter) + phones[t]
            if t < frames - 1:
                leave = np.logaddexp(
                    behind_blank[t + 1, 1:, None],
                    np.r_[behind_sound[t + 1, 1:], never][:, None] + before_same,
                )
                total = np.logaddexp(total, inside + leave)
                gap = np.logaddexp(ahead_blank[t, :-1], np.r_[never, ahead_sound[t, :-1]] + same_around)
                skipped = np.logaddexp(skipped, gap + np.r_[behind_sound[t + 1, 1:], never])
        # Nothing may follow the last sound, so its sentence can also end inside it.
        total[-1] = np.logaddexp(total[-1], inside[-1])
        last = ahead_blank[-1, count - 1]
        skipped[-1] = np.logaddexp(last, ahead_sound[-1, count - 2]) if count > 1 else last

    return [_verdict(word, group, total[k], skipped[k]) for k, (word, group) in enumerate(sounds)]


def _verdict(word: int, group: int, total: np.ndarray, skipped: float) -> Sound:
    scores = np.r_[total, skipped]
    scores = np.exp(scores - scores.max())
    scores /= scores.sum()
    best = int(np.argmax(scores))
    return Sound(word, group, None if best == len(total) else best, float(scores[RIGHT[group]].sum()))


def report(words: list[str], sounds: list[Sound]) -> dict:
    """The take's score from 0 to 100 and its missed sounds, the surest first."""
    judged = [
        sound
        for sound in sounds
        if not (sound.expected in VOWELS and words[sound.word].lower().replace("’", "'") in WEAK)
    ]
    if not judged:
        raise ValueError("There are no words here to score")
    missed = sorted((sound for sound in judged if sound.grade < MISSED), key=lambda sound: sound.grade)
    # A silent take, or one of other words, says nothing about single sounds.
    if len(missed) > len(judged) / 2:
        raise ValueError("This take does not sound like the words to say")
    # A sound earns full marks at grade 1 and none from MISSED down, evenly in log.
    marks = [1 - np.log(max(sound.grade, MISSED)) / np.log(MISSED) for sound in judged]
    return {
        "score": 100 * float(np.mean(marks)),
        "misses": [
            {
                "word": words[sound.word],
                "expected": NAMES[sound.expected],
                "heard": None if sound.heard is None else NAMES[sound.heard],
                "confidence": 1 - sound.grade,
            }
            for sound in missed
        ],
    }
