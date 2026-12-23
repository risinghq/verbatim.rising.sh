"""Serves the scorer on Modal: a take and its words in, a score and the missed sounds out."""

import modal

MODEL = "facebook/wav2vec2-lv-60-espeak-cv-ft"
REVISION = "ae45363bf3413b374fecd9dc8bc1df0e24c3b7f4"


def load_model():
    from transformers import Wav2Vec2ForCTC

    return Wav2Vec2ForCTC.from_pretrained(MODEL, revision=REVISION).eval()


def download_model():
    from huggingface_hub import hf_hub_download

    hf_hub_download(MODEL, "vocab.json", revision=REVISION)
    load_model()


image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "espeak-ng")
    .env({"HF_HOME": "/models"})
    .uv_sync()
    # The model is part of the image, so a cold container downloads nothing.
    .run_function(download_model)
    .add_local_python_source("scorer")
)

app = modal.App("verbatim-pronunciation")


@app.cls(
    image=image,
    cpu=2,
    memory=8192,
    # One take at a time per container, and at most two containers of spend.
    max_containers=2,
    scaledown_window=120,
    timeout=300,
    # A cold container starts from the memory of one that had the model loaded.
    enable_memory_snapshot=True,
)
class Pronunciation:
    @modal.enter(snap=True)
    def load(self):
        import json

        import torch
        from huggingface_hub import hf_hub_download

        torch.set_num_threads(2)
        self.model = load_model()
        with open(hf_hub_download(MODEL, "vocab.json", revision=REVISION)) as file:
            self.vocabulary = json.load(file)

    @modal.asgi_app(requires_proxy_auth=True)
    def web(self):
        from fastapi import FastAPI, File, Form, HTTPException

        web = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

        @web.post("/score")
        def score(file: bytes = File(), text: str = Form(max_length=600)) -> dict:
            try:
                return self.score(file, text)
            except ValueError as error:
                raise HTTPException(422, str(error)) from error

        return web

    def score(self, audio: bytes, text: str) -> dict:
        import torch

        import scorer

        samples = decode(audio)
        with torch.inference_mode():
            log_probs = torch.log_softmax(self.model(torch.from_numpy(samples)[None]).logits[0], -1)
        emissions = scorer.group_probabilities(
            log_probs.double().numpy(), self.vocabulary, blank=self.vocabulary["<pad>"]
        )
        words = scorer.words_of(text)
        return scorer.report(words, scorer.grade(emissions, scorer.sounds_of(words)))


def decode(audio: bytes):
    """The take as the model expects it: one channel at 16 kHz, with mean 0 and variance 1."""
    import subprocess

    import numpy as np

    command = ["ffmpeg", "-v", "error", "-i", "pipe:0", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"]
    decoded = subprocess.run(command, input=audio, capture_output=True, check=False)
    samples = np.frombuffer(decoded.stdout, dtype=np.float32)
    # The model needs 25 ms to say anything.
    if decoded.returncode != 0 or len(samples) < 400:
        raise ValueError("The recording could not be read")
    return (samples - samples.mean()) / (samples.std() + 1e-7)
