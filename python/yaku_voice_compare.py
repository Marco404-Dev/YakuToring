"""Compara cuatro voces de Yaku con la misma frase y cadena de audio."""

import argparse
from contextlib import nullcontext
import sys
import time

import numpy as np

from gota_audio import MAX_PLAY_FRAMES, play, wait_idle
from gota_link import change_baud, open_link
from test_gota_states import ProtocolError
from voice_engines import PIPER_VOICE, VOICE_OPTIONS, voice_engine
from yaku_volume import condition

SAMPLE = "¡Hola! Soy Yaku. ¿Qué necesitas? Hablemos del agua."
CANDIDATES = tuple(voice for voice in VOICE_OPTIONS if voice != PIPER_VOICE)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port")
    parser.add_argument("--voice", action="append", choices=CANDIDATES)
    parser.add_argument("--speed", type=float, default=1)
    parser.add_argument("--pitch", type=int, default=0, help="Tono de Edge en Hz")
    parser.add_argument("--volume", type=float, default=.70)
    parser.add_argument("--check", action="store_true", help="Verifica el PCM sin abrir COM")
    args = parser.parse_args()
    if not (.75 <= args.speed <= 1.5 and -25 <= args.pitch <= 25 and 0 <= args.volume <= 1):
        parser.error("Valores válidos: velocidad 0.75–1.5, tono −25–25 Hz, volumen 0–1.")

    failed = False
    try:
        with (nullcontext() if args.check else open_link(args.port)) as link:
            if link is not None:
                change_baud(link, 921600)
            for voice in args.voice or CANDIDATES:
                print(f"\n{VOICE_OPTIONS[voice]}\n{SAMPLE}", flush=True)
                try:
                    engine = voice_engine(voice, args.pitch if voice.endswith("Neural") else 0,
                                          fallback=False)
                    start = time.perf_counter()
                    pcm = condition(engine.synthesize(SAMPLE, args.speed, 1), args.volume)
                    if not pcm or len(pcm) > MAX_PLAY_FRAMES * 2:
                        raise ValueError("La muestra está vacía o supera el límite de reproducción.")
                    peak = np.abs(np.frombuffer(pcm, dtype="<i2").astype(np.int32)).max()
                    print(f"TTS {time.perf_counter()-start:.2f} s · audio {len(pcm)/32000:.2f} s "
                          f"· pico PCM {peak}", flush=True)
                except Exception as exc:
                    print(f"Muestra omitida ({type(exc).__name__}): {exc}", file=sys.stderr)
                    failed = True
                    continue
                if link is not None:
                    input("Enter para escuchar esta voz en el altavoz de Yaku… ")
                    play(link, pcm)
                    wait_idle(link)
    except (OSError, ProtocolError, EOFError) as exc:
        print(f"Prueba interrumpida: {exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
