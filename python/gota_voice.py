"""Conversación en español con el micrófono y el altavoz de Yaku."""

import argparse
import re
import sys
import time
import unicodedata
from collections import OrderedDict

from gota_audio import MAX_PLAY_FRAMES, play, record, wait_idle
from gota_link import BAUD_RATES, change_baud, open_link, set_state
from test_gota_states import ProtocolError
from voice_engines import EDGE_VOICE, PIPER_VOICE, EdgeSynthesizer, NoSpeech, PiperSynthesizer, Recognizer
from yaku_volume import condition
from yaku_acoustics import PROFILES, voice_eq
from threading import Thread
from uuid import uuid4
from yaku_output import route, scale, voice_on_laptop
from yaku_studio_ipc import cancelled, chat_event, clear_cancel, publish
from yaku_volume import read_preferences

GREETING = "¡Hola! Soy Yaku, tu asistente de monitoreo ambiental. Estoy lista para ayudarte."
SPEECH_CACHE = OrderedDict()


def reply_for(transcript):
    plain = unicodedata.normalize("NFD", transcript.casefold())
    plain = "".join(character for character in plain if not unicodedata.combining(character))
    words = set("".join(character if character.isalnum() else " " for character in plain).split())
    if {"hola", "saludos"}.intersection(words) or "como estas" in plain:
        return GREETING
    if {"agua", "calidad", "ph", "temperatura"}.intersection(words):
        return "Por ahora estamos probando mi voz. Aún no puedo consultar los datos del agua."
    if "gracias" in words:
        return "¡De nada! Aquí estoy para seguir practicando."
    return "Te escuché. Para esta prueba, puedes saludarme o preguntarme por el agua."


def play_reply(link, engine, text, args, label="respuesta predefinida"):
    print(f"Yaku ({label}): {text}", flush=True)
    behavior = getattr(args, "behavior", None)
    studio = getattr(link, "studio", False) is True
    in_chat = studio and label not in {"sistema", "prueba de voz", "repetición"}
    if behavior and behavior.config["mode"] == "silencioso":
        if in_chat:
            chat_event("written", text)
        return
    prefs = read_preferences() if studio else {}
    output = route(prefs)
    if output == "silent":
        if in_chat:
            chat_event("written", text)
        return
    started = time.perf_counter()
    key = (engine, text, args.speed)
    if label in {"confirmación", "despedida", "sistema", "registro del equipo"}:
        pcm = SPEECH_CACHE.get(key)
        if pcm is None:
            pcm = engine.synthesize(text, args.speed, 1)
            if not getattr(engine, "used_fallback", False):
                SPEECH_CACHE[key] = pcm
                if len(SPEECH_CACHE) > 12:
                    SPEECH_CACHE.popitem(last=False)
    else:
        pcm = engine.synthesize(text, args.speed, 1)
    spoken_text = text
    if len(pcm) > MAX_PLAY_FRAMES * 2:
        # Keep one I2S playback transaction. A second transaction would insert a gap.
        sentences = re.split(r"(?<=[.!?])\s+", text, maxsplit=1)
        shortened = sentences[0]
        pcm = engine.synthesize(shortened, args.speed, 1) if len(sentences) > 1 else pcm
        if len(pcm) > MAX_PLAY_FRAMES * 2:
            words = shortened.split()
            limit = max(1, int(len(words) * (MAX_PLAY_FRAMES * 2) / len(pcm) * 0.8))
            shortened = " ".join(words[:limit]).rstrip(",;:") + "…"
            pcm = engine.synthesize(shortened, args.speed, 1)
        print(f"Versión hablada abreviada: {shortened}", flush=True)
        spoken_text = shortened
    if not pcm:
        raise ValueError("La respuesta sintetizada está vacía.")
    if len(pcm) > MAX_PLAY_FRAMES * 2:
        raise ValueError("La voz sintetizada supera el límite de 10 segundos del ESP32.")
    profile = getattr(args, "acoustic_profile", "interior")
    pcm = condition(voice_eq(pcm, profile), (1 if studio else args.volume) * PROFILES[profile][0],
                    getattr(args, "gain", 1.0))
    synthesis = time.perf_counter() - started
    lips = getattr(args, "face2", False) or (
        behavior and getattr(args, "behavior_live", False) and behavior.config["lip_sync"])
    if studio:
        delay = prefs.get("audio_delay_ms", 0)
        thread = None
        laptop_error = False
        voice_command = {"id": uuid4().hex} if output in ("laptop", "both") else None
        transcript = {"full_text": text[:1800]} if spoken_text != text else {}
        def laptop():
            nonlocal laptop_error
            try:
                time.sleep(max(0, delay) / 1000)
                voice_on_laptop(pcm, prefs.get("laptop_volume", 1) * prefs.get("laptop_voice_volume", .8),
                                cancelled=lambda: cancelled(voice_command))
            except Exception as exc:
                laptop_error = True
                publish(audio_error=str(exc))
            finally:
                clear_cancel(voice_command)
                publish(voice_cancel_id=None)
        def playing():
            nonlocal thread
            publish(session="Hablando", chat_stage="Hablando", tts_seconds=synthesis, audio_error=None,
                    voice_cancel_id=voice_command["id"] if voice_command else None)
            if in_chat and output != "laptop":
                chat_event("spoken", spoken_text, **transcript)
            if output in ("laptop", "both"):
                thread = Thread(target=laptop, daemon=True)
                thread.start()
        if output == "laptop":
            set_state(link, "SPEAKING")
            playing()
            thread.join()
            if in_chat:
                if laptop_error:
                    chat_event("written", text)
                else:
                    chat_event("spoken", spoken_text, **transcript)
            set_state(link, "LISTENING")
            transfer, playback = 0., len(pcm) / (2 * 16000)
        else:
            play_data = scale(pcm, args.volume * prefs.get("yaku_volume", 1))
            if output == "both" and delay < 0:
                play_data = bytes(round(-delay * 16) * 2) + play_data
                play_data = play_data[:MAX_PLAY_FRAMES * 2]
            try:
                set_state(link, "SPEAKING")
                transfer, playback = play(link, play_data, lips=lips, on_play=playing)
                wait_idle(link)
                publish(visual=1)
            finally:
                if thread:
                    thread.join()
    else:
        transfer, playback = play(link, pcm, lips=True) if lips else play(link, pcm)
        wait_idle(link)
    print(f"TTS {synthesis:.2f} s · transferencia {transfer:.2f} s · reproducción {playback:.2f} s.",
          flush=True)


def conversation(link, recognizer, engine, args):
    set_state(link, "IDLE")
    while input("Enter para hablar durante 5 s, o q y Enter para salir: ").strip().lower() != "q":
        try:
            # The updated firmware verifies LISTENING before acknowledging capture.
            pcm = record(link, thinking=True)
            set_state(link, "THINKING")
            transcript, elapsed = recognizer.transcribe(pcm)
            print(f"Usuario: {transcript}\nReconocimiento: {elapsed:.2f} s.", flush=True)
            play_reply(link, engine, reply_for(transcript), args)
        except NoSpeech as exc:
            print(f"Sin transcripción: {exc}", file=sys.stderr)
            set_state(link, "ERROR")
            time.sleep(0.9)
            set_state(link, "IDLE")
        except Exception:
            # Show an error when the link is still responsive and preserve the original cause.
            try:
                set_state(link, "ERROR")
                time.sleep(0.9)
                set_state(link, "IDLE")
            except (OSError, ProtocolError):
                pass
            raise
        if args.once:
            return


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port")
    parser.add_argument("--baud", type=int, choices=BAUD_RATES, default=115200)
    parser.add_argument("--model", default="small", help="Modelo multilingüe o directorio local")
    parser.add_argument("--device", choices=("cpu", "cuda"), default="cpu")
    parser.add_argument("--tts", choices=("piper", "edge"), default="piper")
    parser.add_argument("--voice", help="Nombre del modelo Piper o voz en línea de Edge")
    parser.add_argument("--speed", type=float, default=1.0)
    parser.add_argument("--volume", type=float, default=1.0)
    parser.add_argument("--sample", action="store_true", help="Prueba la voz sin abrir el micrófono")
    parser.add_argument("--prepare", action="store_true", help="Carga los modelos sin abrir COM")
    parser.add_argument("--once", action="store_true", help="Finaliza después de un turno")
    args = parser.parse_args()
    if not 0.75 <= args.speed <= 1.5 or not 0 <= args.volume <= 1:
        parser.error("Usa --speed entre 0.75 y 1.5 y --volume entre 0 y 1.")

    try:
        engine = (PiperSynthesizer(args.voice or PIPER_VOICE) if args.tts == "piper"
                  else EdgeSynthesizer(args.voice or EDGE_VOICE))
        recognizer = None if args.sample else Recognizer(args.model, args.device)
        if args.prepare:
            print("Modelos preparados.")
            return 0
        with open_link(args.port) as link:
            if args.baud != 115200:
                change_baud(link, args.baud)
            if args.sample:
                play_reply(link, engine, GREETING, args)
            else:
                print("Demo con respuestas predefinidas. Reconocimiento local en español.", flush=True)
                conversation(link, recognizer, engine, args)
    except (EOFError, KeyboardInterrupt):
        return 130
    except Exception as exc:
        print(f"Error de voz: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
