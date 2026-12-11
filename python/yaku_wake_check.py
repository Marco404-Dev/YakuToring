"""Compare wake settings using synthesized samples or labeled INMP441 trials."""

import argparse
import csv
from pathlib import Path
from statistics import median
from time import perf_counter

from gota_audio import record
from gota_link import change_baud, open_link, set_state
from voice_engines import LAURA_VOICE, PIPER_VOICE, PiperSynthesizer, Recognizer
from yaku_listen import decode, wake_remainder
from yaku_stream import FRAME_SAMPLES, FRAME_SECONDS, Segmenter, Silero
from yaku_wake import DEFAULT_WAKE, wake_segmenter_options

TRIALS = (
    ("Hola Yaku", True), ("Hola", True), ("Hola Yacu, qué es el agua", True),
    ("Hola, buenos días", False), ("¿Qué es el agua?", False), ("[quédate en silencio]", False),
)
FRAME = 2 * FRAME_SAMPLES


def evaluate(pcm, recognizer, revised):
    vad = Silero()
    options = wake_segmenter_options(DEFAULT_WAKE, .55, 1000) if revised else {
        "threshold": .55, "silence_ms": 1000,
    }
    detector = Segmenter(max_seconds=12, **options)
    reason = "sin_inicio_vad"
    for offset in range(0, len(pcm) - FRAME + 1, FRAME):
        frame = pcm[offset:offset + FRAME]
        clip = detector.feed(frame, vad.probability(frame))
        if clip is None:
            continue
        if not clip:
            reason = "segmento_vad_corto"
            continue
        started = perf_counter()
        text, _ = decode(recognizer, clip, -.55 - .65 * DEFAULT_WAKE)
        if (revised or "yacu" not in text.lower() and "iaku" not in text.lower()) and wake_remainder(
                text, DEFAULT_WAKE) is not None:
            return True, "saludo", detector.pause_frames * FRAME_SECONDS + perf_counter() - started
        reason = "frase_fuera_del_patron" if text else "stt_sin_voz_clara"
    return False, reason, None


def capture(port, rounds):
    with open_link(port) as link:
        change_baud(link, 921600)
        for environment in ("silencio", "ruido"):
            input(f"Prepara el ambiente de {environment}. Pulsa Enter para empezar. ")
            for _ in range(rounds):
                for phrase, expected in TRIALS:
                    input(f"Cuando aparezca OK AUDIO RECORDING, di una vez: {phrase}. Pulsa Enter. ")
                    pcm = record(link)
                    set_state(link, "IDLE")
                    yield environment, expected, pcm


def synthetic():
    for name in (LAURA_VOICE, PIPER_VOICE):
        voice = PiperSynthesizer(name)
        for phrase, expected in TRIALS:
            pcm = bytes(20000) if phrase.startswith("[") else voice.synthesize(phrase, 1, .65)
            yield name, expected, bytes(24000) + pcm + bytes(64000)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default="COM8")
    parser.add_argument("--synthetic", action="store_true")
    parser.add_argument("--rounds", type=int, default=3, choices=range(1, 11))
    parser.add_argument("--csv", type=Path, default=Path(".yaku/wake-check.csv"))
    args = parser.parse_args()
    recognizer = Recognizer()
    rows = []
    entries = synthetic() if args.synthetic else capture(args.port, args.rounds)
    for trial, (condition, expected, pcm) in enumerate(entries, 1):
        for version in ("anterior", "nuevo"):
            accepted, reason, latency = evaluate(pcm, recognizer, version == "nuevo")
            rows.append(dict(trial=trial, condition=condition, version=version, expected=expected,
                             accepted=accepted, reason=reason, estimated_latency_s=latency))
    args.csv.parent.mkdir(parents=True, exist_ok=True)
    with args.csv.open("w", newline="", encoding="utf-8") as report:
        writer = csv.DictWriter(report, fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)
    groups = sorted({(row["condition"], row["version"]) for row in rows})
    for condition, version in groups:
        group = [r for r in rows if (r["condition"], r["version"]) == (condition, version)]
        positives = [r for r in group if r["expected"]]
        negatives = [r for r in group if not r["expected"]]
        hits = [r for r in positives if r["accepted"]]
        latency = median(r["estimated_latency_s"] for r in hits) if hits else None
        print(f"{condition} / {version} | aciertos {len(hits)}/{len(positives)} | "
              f"falsas {sum(r['accepted'] for r in negatives)}/{len(negatives)} | mediana estimada {latency}")


if __name__ == "__main__":
    main()
