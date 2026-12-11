"""Compare raw and conditioned INMP441 audio and append digital results to CSV."""

import argparse
import csv
from datetime import datetime
from pathlib import Path

import numpy as np

from gota_audio import play, record, wait_idle
from gota_link import change_baud, open_link
from voice_engines import LAURA_VOICE, NoSpeech, Recognizer, voice_engine
from yaku_acoustics import PROFILES, RATE, db, input_filter, metrics, pcm16, rms, samples, voice_eq
from yaku_behavior import plain
from yaku_music import MusicCommand, Player, blocks, songs
from yaku_volume import condition, read_preferences

REFERENCE = "Hola Yaku, revisemos la calidad del agua y el oxígeno disuelto."


def word_error(reference, observed):
    target, result = plain(reference).split(), plain(observed).split()
    row = list(range(len(result) + 1))
    for i, expected in enumerate(target, 1):
        next_row = [i]
        for j, word in enumerate(result, 1):
            next_row.append(min(row[j] + 1, next_row[j-1] + 1, row[j-1] + (word != expected)))
        row = next_row
    return row[-1] / max(1, len(target))


def estimated_snr(speech, ambient):
    noise = rms(samples(ambient))
    total = rms(samples(speech))
    return db(np.sqrt(max(total * total - noise * noise, 0))) - db(noise) if total > noise > 0 else ""


def append(path, row):
    path.parent.mkdir(parents=True, exist_ok=True)
    header = not path.exists() or path.stat().st_size == 0
    with path.open("a", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(row))
        if header:
            writer.writeheader()
        writer.writerow(row)


def report(args, field, pcm, *, noise=None, seconds="", observed="", compare=False):
    row = {"timestamp": datetime.now().isoformat(timespec="seconds"), "location": args.location,
           "distance_cm": args.distance, "profile": args.profile, "processing": field,
           **metrics(pcm), "ambient_dbfs": metrics(noise)["rms_dbfs"] if noise is not None else "",
           "estimated_snr_db": estimated_snr(pcm, noise) if noise is not None else "",
           "seconds_stt": seconds, "wer": word_error(REFERENCE, observed) if compare else "",
           "transcript": observed, "external_spl_dba": args.spl}
    append(args.csv, row)
    print(row, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default="COM8")
    parser.add_argument("--mode", choices=("compare", "tones", "voice", "music"), default="compare")
    parser.add_argument("--distance", choices=(30, 50, 100, 200), type=int,
                        help="Distancia física anotada en centímetros")
    parser.add_argument("--profile", choices=PROFILES, default="exterior")
    parser.add_argument("--location", default="sin especificar")
    parser.add_argument("--csv", type=Path, default=Path(".yaku/acoustics.csv"))
    parser.add_argument("--spl", type=float, help="Lectura dBA anotada desde un sonómetro externo")
    args = parser.parse_args()
    if args.mode == "compare" and args.distance is None:
        parser.error("La comparación de micrófono requiere --distance 30, 50, 100 o 200.")
    with open_link(args.port) as link:
        change_baud(link, 921600)
        if args.mode == "tones":
            t = np.arange(RATE // 2) / RATE
            for hz in (250, 500, 1000, 2000, 4000):
                tone = .035 * np.sin(2 * np.pi * hz * t) * np.minimum(1, np.minimum(t, .5-t) / .03)
                pcm = pcm16(tone)
                play(link, pcm)
                wait_idle(link)
                report(args, f"tono_{hz}_Hz", pcm)
            return
        if args.mode == "voice":
            raw = voice_engine(LAURA_VOICE).synthesize(REFERENCE, 1, 1)
            pcm = condition(voice_eq(raw, args.profile), .7 * PROFILES[args.profile][0])
            play(link, pcm)
            wait_idle(link)
            report(args, "voz_salida", pcm)
            return
        if args.mode == "music":
            result = Player().perform(link, MusicCommand("title", "jingle bells"))
            if result:
                raise ValueError(result)
            prefs = read_preferences()
            music_profile = prefs.get("acoustic_profile", "interior")
            gain = np.clip(prefs.get("music_volume", .65) * PROFILES[music_profile][1], 0, 1)
            track = next(path for path in songs() if path.stem == "Jingle Bells")
            pcm = pcm16(samples(b"".join(blocks(track))) * gain)
            args.profile = music_profile
            report(args, "musica_salida", pcm)
            return
        recognizer = Recognizer()
        input("Enter para medir cinco segundos de ambiente. Mantén silencio… ")
        ambient = record(link)
        print(f'Frase de referencia: «{REFERENCE}»')
        input("Enter, espera la confirmación AUDIO RECORDING y di la frase… ")
        speech = record(link)
    for label, pcm, noise in (("crudo", speech, ambient),
                               ("procesado", input_filter(speech, args.profile),
                                input_filter(ambient, args.profile))):
        try:
            transcription, seconds = recognizer.transcribe(pcm)
        except NoSpeech:
            transcription, seconds = "", ""
        report(args, label, pcm, noise=noise, seconds=seconds, observed=transcription, compare=True)


if __name__ == "__main__":
    main()
