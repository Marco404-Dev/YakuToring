"""Extract an RMS envelope every 20 ms for offline browser playback."""

import json
from pathlib import Path

import numpy as np

from voice_engines import convert_frames

ROOT = Path(__file__).resolve().parents[1] / "assets"


def levels(path):
    import av

    with av.open(str(path)) as source:
        pcm = convert_frames(source.decode(audio=0), 1)
    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
    size = 320
    blocks = np.pad(samples, (0, -len(samples) % size)).reshape(-1, size)
    energy = np.sqrt(np.mean(blocks**2, axis=1))
    scale = max(.008, np.quantile(energy, .95))
    return np.round(np.clip((energy-.005)/scale, 0, 1), 3).tolist()


def main():
    data = {"camila": levels(ROOT / "yaku-2/camila.mp3"),
            "music": levels(ROOT / "music/Jingle Bells.wav")}
    (ROOT / "yaku-2/envelopes.js").write_text(
        "window.yakuEnvelopes = " + json.dumps(data, separators=(",", ":")) + ";\n", encoding="ascii")
    print({label: len(envelope) / 50 for label, envelope in data.items()})


if __name__ == "__main__":
    main()
