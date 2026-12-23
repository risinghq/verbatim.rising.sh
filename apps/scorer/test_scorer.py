import shutil

import numpy as np
import pytest

import scorer


def take(*said: str) -> np.ndarray:
    """What the model gives for a clear take of these sounds, each between two blanks."""
    frames = []
    for symbol in said:
        for column in (0, scorer.INDEX[symbol] + 1, 0):
            frame = np.full(len(scorer.GROUPS) + 1, 1e-4)
            frame[column] = 1
            frames.append(frame / frame.sum())
    return np.log(np.array(frames))


def score(emissions: np.ndarray, *words: tuple[str, str]) -> dict:
    sounds = [(i, scorer.INDEX[symbol]) for i, (_, spoken) in enumerate(words) for symbol in spoken.split()]
    return scorer.report([word for word, _ in words], scorer.grade(emissions, sounds))


RIVER = ("river", "ɹ ɪ v ɚ")


def test_a_clear_take_misses_nothing():
    report = score(take("ɹ", "ɪ", "v", "ɚ"), RIVER)
    assert report["misses"] == []
    assert report["score"] > 95


def test_a_replaced_sound_is_named_with_what_was_heard():
    [miss] = score(take("ɹ", "ɪ", "b", "ɚ"), RIVER)["misses"]
    assert (miss["word"], miss["expected"], miss["heard"]) == ("river", "v", "b")


@pytest.mark.parametrize("position", range(4))
def test_a_sound_left_out_is_heard_as_nothing(position):
    sounds = RIVER[1].split()
    left = sounds[:position] + sounds[position + 1 :]
    [miss] = score(take(*left), RIVER)["misses"]
    assert (miss["expected"], miss["heard"]) == (sounds[position], None)


def test_a_dropped_r_and_a_tapped_t_are_right():
    assert score(take("k", "ɑː", "ɾ"), ("cart", "k ɑːɹ t"))["misses"] == []


def test_the_vowel_of_a_weak_word_is_not_judged():
    assert score(take("ð", "iː", "k", "æ", "t"), ("the", "ð ə"), ("cat", "k æ t"))["misses"] == []


def test_a_take_of_other_words_is_refused():
    with pytest.raises(ValueError, match="does not sound like"):
        score(take("m", "oʊ", "s", "k"), RIVER)


@pytest.mark.skipif(shutil.which("espeak-ng") is None, reason="needs espeak-ng, which CI installs")
def test_text_becomes_the_sounds_of_each_word():
    words = scorer.words_of("It's a river, isn’t it?")
    assert words == ["It's", "a", "river", "isn’t", "it"]
    sounds = [scorer.NAMES[group] for position, group in scorer.sounds_of(words) if position == 2]
    assert sounds == ["ɹ", "ɪ", "v", "ɚ"]
