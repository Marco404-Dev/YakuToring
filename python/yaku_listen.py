"""Escucha continua local de «Hola Yaku» con Silero y Faster Whisper."""

import argparse
import os
import re
import struct
import sys
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
from enum import Enum, auto

from gota_link import (DeviceIdentity, change_baud, enable_advanced_panel, open_link,
                       reconnect_sessions, set_state, show_visual)
from yaku_studio_ipc import (cancelled as studio_cancelled, chat_event, clear_chat,
                             complete as studio_complete,
                             publish as studio_publish, take as studio_take)
from gota_voice import play_reply, reply_for
from test_gota_states import ProtocolError
from voice_engines import PIPER_VOICE, NoSpeech, Recognizer, voice_engine
from yaku_behavior import PROFILES, Behavior, intent, plain, reaction
from yaku_panel import touch_action
from yaku_acoustics import PROFILES, VadInput, acoustic_intent, input_filter, metrics
from yaku_music import MusicCommand, Player, music_intent
from yaku_stream import AudioStream, FRAME_SECONDS, Segmenter, Silero, VISUAL_IDS
from yaku_llm import DEFAULT_MODEL, ConversationMemory, Ollama, ReplyCancelled
from yaku_knowledge import Knowledge, evidence_messages, live_data_request, team_answer
from yaku_platform import local_config, platform_answer, scientific_answer
from yaku_volume import RUNTIME, STATE, read_preferences, update_preferences, volume_command, write_state
from yaku_wake import DEFAULT_WAKE, wake_segmenter_options


def behavior_log(message):
    STATE.mkdir(exist_ok=True)
    with (STATE / "behavior.log").open("a", encoding="utf-8") as log:
        log.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} pid={os.getpid()} {message}\n")


def desktop_state(stage, **details):
    try:
        write_state(RUNTIME, {"pid": os.getpid(), "stage": stage, **details})
    except OSError as exc:
        # Windows can briefly keep the destination open while another process reads it.
        behavior_log(f"estado de bandeja no publicado: {type(exc).__name__}: {exc}")

WAKE_ONLY = object()
DESKTOP_PAUSE = object()
DESKTOP_STOP = object()
BEHAVIOR_TEST_DONE = object()


class Phase(Enum):
    AUTONOMOUS = auto()
    SLEEP = auto()
    LISTENING = auto()
    IDLE = auto()


def wake_remainder(text, sensitivity):
    if re.fullmatch(r"\W*hola\W*", text, re.IGNORECASE):
        return ""
    names = "yaku|yacu|iaku" if sensitivity >= 0.5 else "yaku"
    match = re.match(rf"^\W*hola[^\w]+(?:{names})\b[^\w]*", text, re.IGNORECASE)
    return text[match.end():].strip() if match else None


def decode(recognizer, pcm, minimum, profile="interior", diagnostics=False):
    try:
        if profile != "interior":
            pcm = input_filter(pcm, profile)
        # A neutral pad and a vocabulary hint help Whisper with a short proper name.
        return recognizer.transcribe(bytes(6400) + pcm + bytes(6400), vad=False,
                                     min_logprob=minimum, hotwords="Hola Yaku")
    except NoSpeech as exc:
        if diagnostics:
            chat_event("diagnostic", "Whisper descartó el candidato por silencio o baja confianza.",
                       original=exc.raw)
        return "", 0.0


def wait_question(stream, recognizer, vad, args, *, phase=Phase.SLEEP):
    if phase is Phase.AUTONOMOUS:
        with ThreadPoolExecutor(max_workers=1) as pool:
            return _wait_question(stream, recognizer, vad, args, phase, pool)
    return _wait_question(stream, recognizer, vad, args, phase)


def _wait_question(stream, recognizer, vad, args, phase, pool=None):
    following = phase in (Phase.IDLE, Phase.LISTENING)
    sensitivity = args.wake_sensitivity
    def segmenter():
        if following:
            return Segmenter(args.vad_threshold, args.silence_ms, args.max_seconds)
        return Segmenter(max_seconds=args.max_seconds,
                         **wake_segmenter_options(sensitivity, args.vad_threshold, args.silence_ms))

    detector = segmenter()
    vad_input = VadInput()
    wait_seconds = (getattr(args, "sleep_seconds", 12) if phase is Phase.IDLE else
                    args.wait_seconds)
    touch = False
    wait_frames = 0
    next_control = 0.0
    behavior = getattr(args, "behavior", None)
    shown = getattr(args, "passive_face", None)
    pending = None
    speech = None
    queued_candidate = None
    confirmations = set()
    changes = 0
    last_selection = None
    confirm = getattr(args, "behavior_confirm", False)
    current_config = behavior.config.copy() if behavior else None
    gesture_face, gesture_until = None, 0
    next_level = 0.
    chat_stage = None
    studio = getattr(getattr(stream, "link", None), "studio", False) is True
    diagnostics = False

    while True:
        if getattr(args, "desktop", False) and time.monotonic() >= next_control:
            next_control = time.monotonic() + .15
            prefs = read_preferences()
            diagnostics = studio and prefs.get("chat_diagnostics", False)
            selected = prefs.get("wake_sensitivity", args.wake_sensitivity)
            if (not following and type(selected) in (int, float) and 0 <= selected <= 1
                    and sensitivity != selected and not detector.active and speech is None):
                sensitivity = args.wake_sensitivity = selected
                detector = segmenter()
            if behavior:
                behavior.configure(prefs)
                if behavior.config != current_config:
                    current_config = behavior.config.copy()
                    behavior_log(f"preferencias {current_config}")
            if prefs.get("stop"):
                return DESKTOP_STOP
            if command := studio_take():
                return command
            if getattr(args, "manual_until", 0) and time.monotonic() >= args.manual_until:
                return {"action": "automatic"}
            args.volume = prefs.get("volume", args.volume)
            args.sleep_seconds = prefs.get("sleep_seconds", args.sleep_seconds)
            args.wake_hola = prefs.get("wake_hola", True)
            args.wake_yaku = prefs.get("wake_yaku", True)
            if prefs.get("acoustic_profile") in PROFILES:
                args.acoustic_profile = prefs["acoustic_profile"]
            player = getattr(args, "player", None)
            if player and (request := player.desktop_request(prefs)):
                if behavior:
                    behavior.interrupt()
                return request
            if prefs.get("muted"):
                return DESKTOP_PAUSE
        pcm = stream.next()
        if studio:
            now = time.monotonic()
            if now >= next_level:
                samples = struct.unpack("<512h", pcm)
                peaks = [max(map(abs, samples[i:i + 16])) for i in range(0, 512, 16)]
                studio_publish(microphone=metrics(pcm), pcm_frames=stream.sequence,
                               mic_wave=peaks, mic_at=time.time())
                next_level = now + .2
        mic_profile = (getattr(args, "acoustic_profile", "interior")
                       if getattr(args, "mic_processing", False) else "interior")
        vad_pcm = vad_input.process(pcm, mic_profile)
        complete = detector.feed(pcm, vad.probability(vad_pcm))
        stage = ("Transcribiendo" if speech else "Recibiendo voz" if detector.active else
                 "Escuchando nuevamente" if phase is Phase.IDLE else "Escuchando" if following else
                 "Esperando activación")
        if studio and stage != chat_stage:
            studio_publish(chat_stage=stage,
                           input_state="Voz detectada" if detector.active else "Audio recibido")
            chat_stage = stage
        minimum = -0.55 - 0.65 * sensitivity
        if not following and stream.touched is True:
            if behavior and behavior.panel:
                action = touch_action(stream.touch_point, shown)
                touch = action == "wake"
                if action in ("IDLE", "HAPPY", "THINKING"):
                    behavior.interrupt()
                    gesture_face, gesture_until = action, time.monotonic() + 1.4
            else:
                touch = True
        if touch and not detector.active and not complete:
            if behavior:
                behavior.interrupt()
            if studio:
                chat_event("touch", "Activación desde la pantalla Nextion.")
            return WAKE_ONLY
        if pool and speech and speech.done():
            text, elapsed = speech.result()
            speech = None
            result = wake_result(text, elapsed, args, behavior)
            if result is not None:
                return result
            if queued_candidate is not None:
                speech = pool.submit(decode, recognizer, queued_candidate, minimum, mic_profile, diagnostics)
                queued_candidate = None
        if pool:
            now = time.monotonic()
            if pending:
                requested, sent = pending
                expected = f"{VISUAL_IDS[requested]:X}".encode("ascii")
                if stream.confirmation == expected:
                    behavior_log(f"confirmada Nextion sys1={expected.decode()} estado={requested}")
                    if getattr(getattr(stream, "link", None), "studio", False) is True:
                        studio_publish(visual=VISUAL_IDS[requested])
                    shown = requested
                    pending = None
                    confirmations.add(requested)
                    changes += 1
                elif stream.confirmation == b"!" or now - sent > 1.5:
                    behavior_log(f"sin confirmación Nextion estado={requested}")
                    shown = requested  # Avoid a command storm if the panel does not reply.
                    pending = None
            if now >= getattr(args, "startup_until", 0) and not getattr(args, "manual_until", 0):
                desired = gesture_face if now < gesture_until else behavior.tick(now)
                selection = behavior.activity, behavior.until
                if selection != last_selection and behavior.activity:
                    behavior_log(f"inactividad={now - behavior.started:.1f}s "
                                 f"selección={behavior.activity} duración={behavior.until - now:.1f}s")
                last_selection = selection
                if pending is None and desired != shown:
                    wire = stream.face(desired, confirm=True) if confirm else stream.face(desired)
                    behavior_log(f"inactividad={now - behavior.started:.1f}s "
                                 f"actividad={behavior.activity or 'ninguna'} estado={desired} "
                                 f"comando={wire!r}" + ("" if confirm else " firmware sin confirmación en PCM"))
                    if confirm:
                        pending = desired, now
                    else:
                        shown = desired
            test_end = getattr(args, "behavior_test_end", None)
            if test_end is not None and now >= test_end and pending is None:
                message = (f"Prueba autónoma: {changes} cambios confirmados, "
                           f"estados={','.join(sorted(confirmations))}, tramas={stream.sequence}.")
                behavior_log(message)
                print(message, flush=True)
                if changes < 10 or len(confirmations) < 2:
                    raise ProtocolError("Confirmaciones insuficientes en la prueba autónoma.")
                return BEHAVIOR_TEST_DONE
        if complete is None:
            if following and not detector.active:
                wait_frames += 1
                if wait_frames * FRAME_SECONDS >= wait_seconds:
                    return None
            continue

        if not complete:
            if not following:
                behavior_log("activación descartada: segmento VAD demasiado corto")
            if studio and (following or diagnostics):
                chat_event("notice" if following else "diagnostic", "Silero detectó un segmento demasiado corto.")
            continue
        if following:
            return complete
        if pool and not touch:
            if speech is None:
                speech = pool.submit(decode, recognizer, complete, minimum, mic_profile, diagnostics)
            else:
                if queued_candidate is not None:
                    behavior_log("activación descartada: candidato anterior sustituido durante STT")
                queued_candidate = complete
            continue
        if speech:
            speech.result()  # Wait for the single recognizer before decoding a touch-associated segment.
        if studio:
            studio_publish(chat_stage="Transcribiendo")
        text, elapsed = decode(recognizer, complete, -1.2 if touch else minimum, mic_profile, diagnostics)
        result = wake_result(text, elapsed, args, behavior, touch)
        if result is not None:
            return result


def wake_result(text, elapsed, args, behavior, touch=False):
    remainder = wake_remainder(text, args.wake_sensitivity)
    if not touch and remainder is not None:
        named = plain(text) != "hola"
        if not getattr(args, "wake_yaku" if named else "wake_hola", True):
            behavior_log("activación descartada: frase deshabilitada")
            if getattr(args, "chat_enabled", False) and read_preferences().get("chat_diagnostics", False):
                chat_event("diagnostic", "Frase de activación deshabilitada.", original=text)
            return None
    if remainder is None and plain(text).startswith("yaku ") and (
            intent(text) or music_intent(text) or acoustic_intent(text)):
        remainder = text
    if touch and remainder is None:
        remainder = text
    if remainder is None:
        reason = "Whisper sin voz clara o confianza insuficiente" if not text else "frase fuera del patrón"
        behavior_log(f"activación descartada: {reason}")
        if text and getattr(args, "chat_enabled", False) and read_preferences().get("chat_diagnostics", False):
            chat_event("diagnostic", reason, original=text)
        return None
    if behavior:
        behavior.interrupt()
    print("Activación detectada. Despertando…", flush=True)
    method = "toque" if touch else "saludo con pregunta" if remainder else "saludo"
    behavior_log(f"activación aceptada: {method}; STT={elapsed:.2f}s")
    if getattr(args, "chat_enabled", False):
        chat_event("mic" if text else "touch", text or "Activación desde la pantalla Nextion.",
                   activation=True, interpreted=remainder if remainder != text else None)
        args.wake_logged = bool(remainder)
    return (remainder, elapsed) if remainder else WAKE_ONLY


def farewell(text):
    text = "".join(c for c in unicodedata.normalize("NFD", text.casefold())
                   if not unicodedata.combining(c))
    words = " ".join(re.findall(r"\w+", text))
    return bool(re.fullmatch(r"(gracias yaku|hasta luego(?: yaku)?|eso es todo(?: yaku)?)", words))


def conversation_indicator(link, mode):
    if getattr(link, "conversation_hud", False) is True:
        link.request(f"HUD FLOW {mode}", {b"OK HUD FLOW"})
    if getattr(link, "studio", False) is True:
        studio_publish(session={1: "En reposo", 2: "Escuchando", 3: "Procesando", 4: "Procesando"}[mode],
                       chat_stage={1: "Esperando activación", 2: "Escuchando nuevamente",
                                   3: "Procesando consulta", 4: "Procesando consulta"}[mode])


def studio_control(link, args, command, memory, behavior, engine):
    action = command["action"]
    answer = {"confirmed": True}
    if action == "visual":
        if not args.face2:
            studio_complete(command, error="Activa el panel Yaku 2.0.")
            return None
        show_visual(link, command["visual"])
        args.manual_until = time.monotonic() + command["seconds"] if command["seconds"] else float("inf")
        answer["visual"] = command["visual"]
    elif action in ("wake", "listen", "idle", "sleep", "clear", "automatic"):
        args.manual_until = 0
        listening = action in ("wake", "listen")
        if not listening:
            memory.clear()
            if behavior:
                behavior.reset(time.monotonic(), sleep=action == "sleep")
        conversation_indicator(link, 2 if listening else 1)
        set_state(link, "LISTENING" if listening else "SLEEP" if action == "sleep" else "IDLE")
        studio_complete(command if "id" in command else None, **answer)
        return Phase.LISTENING if listening else Phase.AUTONOMOUS if args.behavior_live else Phase.SLEEP
    elif action == "ping":
        link.request("PING", {b"PONG"})
    elif action == "mic_test":
        with link.writer, AudioStream(link) as stream:
            answer["metrics"] = metrics(b"".join(stream.next() for _ in range(32)))
    elif action in ("voice_test", "replay"):
        play_reply(link, engine, command["text"], args,
                   "repetición" if action == "replay" else "prueba de voz")
    elif action == "reconnect":
        studio_complete(command, accepted=True)
        raise ProtocolError("Reconexión solicitada desde Studio.")
    studio_complete(command, **answer)


def reply_audio_enabled(command):
    return command is None or command.get("speak", read_preferences().get("voice_chat", True))


def run(link, args, recognizer, engine, llm=None):
    memory = ConversationMemory(args.history_turns)
    behavior = getattr(args, "behavior", None)
    live = getattr(args, "behavior_live", False)
    args.player = Player()
    args.manual_until = 0
    args.chat_enabled = getattr(link, "studio", False) is True
    studio_command = None
    phase = Phase.AUTONOMOUS if live else Phase.SLEEP
    conversation_indicator(link, 1)
    args.startup_until = time.monotonic() + .72 if live else 0
    ready = False
    while True:
        args.wake_logged = False
        passive = phase in (Phase.SLEEP, Phase.AUTONOMOUS)
        if phase is Phase.AUTONOMOUS:
            args.passive_face = ("STARTUP" if time.monotonic() < args.startup_until else
                                 behavior.tick(time.monotonic()))
        else:
            args.passive_face = phase.name if passive else "LISTENING"
        if not args.manual_until:
            set_state(link, args.passive_face)
        print("Yaku está disponible. Di «Hola» o «Hola Yaku», o toca la pantalla."
              if passive else "Escuchando otra pregunta…", flush=True)
        try:
            prefs = read_preferences() if getattr(args, "desktop", False) else {}
            if prefs.get("stop"):
                return
            if prefs.get("muted"):
                if not ready:
                    desktop_state("listo", port=link.serial.port)
                    ready = True
                result = studio_take() or args.player.desktop_request(prefs)
                if result is None:
                    time.sleep(.25)
                    continue
            else:
                with (link.writer if getattr(link, "hud", False) is True else nullcontext()):
                    with AudioStream(link) as stream:
                        if not ready and getattr(args, "desktop", False):
                            desktop_state("listo", port=link.serial.port)
                            behavior_log(f"captura lista puerto={link.serial.port}")
                            ready = True
                        result = wait_question(stream, recognizer, Silero(), args, phase=phase)
            if isinstance(result, dict):
                if result["action"] != "chat":
                    if result["action"] == "clear":
                        clear_chat()
                    phase = studio_control(link, args, result, memory, behavior, engine) or phase
                    if result["action"] in ("voice_test", "replay"):
                        conversation_indicator(link, 1 if passive else 2)
                    continue
                studio_command = result
                if studio_cancelled(studio_command):
                    studio_complete(studio_command, error="Respuesta cancelada.")
                    studio_command = None
                    continue
                passive = False
                phase = Phase.LISTENING
                result = (studio_command["text"], 0.)
            if result is BEHAVIOR_TEST_DONE:
                set_state(link, "IDLE")
                return
            if isinstance(result, MusicCommand):
                message = args.player.perform(link, result, desktop=True,
                                              muted=behavior.config["mode"] == "silencioso")
                if message:
                    print(message, flush=True)
                if not passive or args.player.paused:
                    phase = Phase.LISTENING
                    conversation_indicator(link, 2)
                else:
                    conversation_indicator(link, 1)
                continue
            if getattr(args, "behavior_test_end", None) is not None:
                raise ProtocolError("La prueba autónoma recibió una activación antes de finalizar.")
            if result is DESKTOP_STOP:
                conversation_indicator(link, 1)
                set_state(link, "IDLE")
                return
            if result is DESKTOP_PAUSE or result is None:
                conversation_indicator(link, 1)
                phase = Phase.AUTONOMOUS if live else Phase.SLEEP
                if behavior:
                    behavior.reset(time.monotonic())
                memory.clear()
                continue
            if passive:
                conversation_indicator(link, 2)
                set_state(link, "HAPPY")
                if not (isinstance(result, tuple) and (intent(result[0]) or music_intent(result[0]))):
                    greeting = read_preferences().get("greeting") if getattr(args, "desktop", False) else None
                    play_reply(link, engine, greeting or "¡Hola! ¿Qué necesitas?", args, "confirmación")
                phase = Phase.LISTENING
                if result is WAKE_ONLY:
                    continue
                set_state(link, "LISTENING")
            conversation_indicator(link, 3)
            set_state(link, "THINKING")
            if isinstance(result, bytes):
                if args.chat_enabled:
                    studio_publish(chat_stage="Transcribiendo", input_state="Voz detectada")
                profile = getattr(args, "acoustic_profile", "interior")
                if metrics(result)["clip_samples"]:
                    print("El audio del micrófono llegó con saturación digital.", flush=True)
                if getattr(args, "mic_processing", False) and profile != "interior":
                    result = input_filter(result, profile)
                question, elapsed = recognizer.transcribe(result, vad=False)
            else:
                question, elapsed = result
            if args.chat_enabled:
                if not args.wake_logged:
                    chat_event("web" if studio_command else "mic", question)
                studio_publish(chat_stage="Procesando consulta",
                               input_state="Transcripción válida" if not studio_command else None)
            print(f"Usuario: {question}\nSTT: {elapsed:.2f} s.", flush=True)
            trace = None
            scientific = bool(studio_command and studio_command.get("scientific"))
            if not scientific and (music := music_intent(question, music_volume=bool(args.player.queue))):
                behavior_log(f"comando local de música: {music.action}")
                conversation_indicator(link, 2)
                message = args.player.perform(link, music, desktop=getattr(args, "desktop", False),
                                              muted=bool(behavior and behavior.config["mode"] == "silencioso"))
                if message and reply_audio_enabled(studio_command):
                    play_reply(link, engine, message, args, "música")
                elif message and args.chat_enabled:
                    chat_event("written", message)
                studio_complete(studio_command, answer=message or "Operación musical completada.")
                studio_command = None
                phase = Phase.LISTENING
                continue
            if not scientific and (acoustic := acoustic_intent(question)):
                args.acoustic_profile = acoustic
                update_preferences(acoustic_profile=acoustic)
                if reply_audio_enabled(studio_command):
                    play_reply(link, engine, f"Perfil {acoustic} activado.", args, "perfil acústico")
                elif args.chat_enabled:
                    chat_event("written", f"Perfil {acoustic} activado.")
                studio_complete(studio_command, answer=f"Perfil {acoustic} activado.")
                studio_command = None
                phase = Phase.LISTENING
                continue
            command = intent(question) if behavior else None
            ending = not scientific and (farewell(question) or command == ("sleep", None))
            if scientific:
                response, trace = scientific_answer(question)
                label = "agente científico de YakuToring"
            elif ending:
                set_state(link, "HAPPY")
                goodbye = read_preferences().get("farewell") if getattr(args, "desktop", False) else None
                response, label = goodbye or "¡Hasta luego! Aquí estaré cuando me necesites.", "despedida"
            elif command:
                action, value = command
                label = "comando local"
                if action in {"mode", "personality"}:
                    behavior.configure({action: value})
                    update_preferences(**{action: value})
                    response = f"De acuerdo. Ahora uso {value}."
                    ending = action == "mode" and value == "descanso"
                elif action == "sonrie":
                    set_state(link, "HAPPY")
                    response = "¡Con gusto!"
                elif action == "despierta":
                    response = "Ya estoy despierta."
                elif action == "que estas haciendo":
                    previous = behavior.interrupted
                    response = (f"Estaba {behavior.catalog()[previous].label}." if previous else
                                "Estaba esperando una interacción.")
                elif action == "que animaciones puedes hacer":
                    response = "Puedo observar, parpadear, sonreír, mostrar concentración y respirar al descansar."
                elif action == "cambia de personalidad":
                    response = f"Puedes elegir entre {', '.join(PROFILES)}."
                elif action == "animation" and behavior.schedule(value, time.monotonic()):
                    response = f"¡Vamos! Ahora estaré {behavior.catalog()[value].label}."
                else:
                    response = "Esa actividad aún no está disponible en mi pantalla."
            elif (volume := volume_command(question, getattr(args, "volume", 1.0))) is not None:
                level, valid = volume
                if valid:
                    args.volume = level
                    update_preferences(volume=level)
                response = (f"Mi volumen está al {round(level * 100)} por ciento." if valid else
                            "Puedo ajustar el volumen entre cero y cien por ciento.")
                label = "volumen"
            elif (answer := team_answer(question)):
                response, label = answer, "registro del equipo"
            elif (answer := platform_answer(question)):
                response, label = answer, "API local de YakuToring"
            elif live_data_request(question):
                response, label = "Indica qué medición de YakuToring quieres consultar.", "datos en vivo"
            elif llm:
                if args.chat_enabled:
                    studio_publish(chat_stage="Generando respuesta")
                if (face := reaction(question)) and (not behavior or behavior.config["expression_intensity"] > 0):
                    set_state(link, face)
                messages = evidence_messages(memory.messages(question), Knowledge())
                if getattr(args, "desktop", False):
                    instructions = read_preferences().get("custom_instructions")
                    if instructions:
                        messages[0]["content"] += "\nPreferencias de estilo del usuario: " + instructions
                if behavior and (behavior.config["personality"] == "profesional" or
                                 behavior.config["mode"] == "presentacion"):
                    messages[0]["content"] += " Usa un tono técnico, preciso y sobrio."
                if getattr(args, "demo", False):
                    messages[0]["content"] += (" En esta exposición, explica con claridad el método y el alcance "
                                               "de la evidencia. Identifica el documento cuando sea importante.")
                reply = (llm.reply(messages, cancelled=lambda: studio_cancelled(studio_command))
                         if studio_command else llm.reply(messages))
                if getattr(link, "studio", False) is True:
                    studio_publish(llm_seconds=reply.seconds, stt_seconds=elapsed)
                response, label = reply.text, llm.model
                print(f"LLM: {reply.seconds:.2f} s · primer token {reply.first_token:.2f} s · "
                      f"{reply.tokens_per_second:.1f} tokens/s", flush=True)
            else:
                response, label = reply_for(question), "respuesta predefinida"
            if ending:
                conversation_indicator(link, 4)
            if studio_cancelled(studio_command):
                raise ReplyCancelled()
            studio_complete(studio_command, answer=response, source=label, stt_seconds=elapsed,
                            **({"trace": trace} if trace is not None else {}))
            if reply_audio_enabled(studio_command):
                play_reply(link, engine, response, args, label)
            elif args.chat_enabled:
                chat_event("written", response)
            studio_command = None
            conversation_indicator(link, 1 if ending or args.once else 2)
            if ending:
                memory.clear()
            else:
                memory.remember(question, response)
            if ending and behavior:
                behavior.reset(time.monotonic(), sleep=True)
            phase = ((Phase.AUTONOMOUS if live else Phase.SLEEP)
                     if ending else Phase.IDLE)
            if args.once:
                set_state(link, "SLEEP" if ending else "IDLE")
                return
        except ReplyCancelled:
            studio_complete(studio_command, error="Respuesta cancelada.")
            studio_command = None
            conversation_indicator(link, 2)
            phase = Phase.LISTENING
        except NoSpeech as exc:
            if args.chat_enabled:
                chat_event("notice", str(exc))
                if exc.raw and read_preferences().get("chat_diagnostics", False):
                    chat_event("diagnostic", "Transcripción descartada por confianza.", original=exc.raw)
            print(f"Sin transcripción: {exc}", file=sys.stderr)
            set_state(link, "ERROR")
            time.sleep(0.9)
            conversation_indicator(link, 2)
            phase = Phase.IDLE
            continue
        except (OSError, ProtocolError):
            studio_complete(studio_command, error="Se perdió la comunicación con el dispositivo.")
            raise
        except Exception:
            try:
                set_state(link, "ERROR")
                time.sleep(0.9)
                set_state(link, "IDLE")
            except (ProtocolError, OSError):
                pass
            raise


def run_connected(link, args, preferences, recognizer, engine, llm):
    change_baud(link, 921600)
    if args.stream_test is not None:
        set_state(link, "IDLE")
        with AudioStream(link) as stream:
            frames = round(args.stream_test / FRAME_SECONDS)
            vad = Silero()
            for index in range(frames):
                if index == 0:
                    stream.listening()
                vad.probability(stream.next())
        link.request("STATUS", {b"OK STATUS LISTENING CONFIRMED"})
        set_state(link, "IDLE")
        print(f"{stream.sequence} tramas verificadas por secuencia y CRC.")
    else:
        capability = link.request("CAPS", {b"OK CAPS BEHAVIOR1", b"OK CAPS BEHAVIOR2", b"OK CAPS BEHAVIOR3",
                                           b"OK CAPS BEHAVIOR4",
                                           b"ERR INVALID_COMMAND"})
        args.behavior_live = not args.legacy_behavior and capability != b"ERR INVALID_COMMAND"
        advanced = capability in {b"OK CAPS BEHAVIOR3", b"OK CAPS BEHAVIOR4"}
        args.behavior_confirm = advanced or capability == b"OK CAPS BEHAVIOR2"
        args.behavior = Behavior(time.monotonic(), preferences)
        if args.behavior_test:
            if not args.behavior_confirm:
                raise ProtocolError("La prueba requiere firmware BEHAVIOR2.")
            now = time.monotonic()
            args.behavior = Behavior(now, {"personality": "juguetona", "attention_seconds": 5},
                                     test_cadence=True)
            args.behavior_test_end = now + args.behavior_test
        args.face2 = args.face2 or preferences.get("face2", False)
        panel_enabled = args.face2 or args.advanced_hmi or preferences.get("advanced_hmi", False)
        if panel_enabled and args.behavior_live:
            if not advanced:
                raise ProtocolError("El HMI ampliado requiere firmware BEHAVIOR3.")
            enable_advanced_panel(link, face2=args.face2)
            args.behavior.panel = True
            if args.face2:
                if capability == b"OK CAPS BEHAVIOR4":
                    link.hud = link.request("HUD ON", {b"OK HUD", b"ERR HUD_UNAVAILABLE"}) == b"OK HUD"
                    if link.hud:
                        link.conversation_hud = link.request(
                            "HUD FLOW 1", {b"OK HUD FLOW", b"ERR INVALID_COMMAND"}) == b"OK HUD FLOW"
                style = preferences.get("face_style", "B")
                link.request(f"FACE {style if style in ('A','B','C') else 'B'}", {b"OK FACE"})
        elif advanced:
            link.request("PANEL 1", {b"OK PANEL 1"})
        behavior_log(f"inicio puerto={link.serial.port} capacidad={capability!r} "
                     f"motor={args.behavior_live} configuración={args.behavior.config}")
        if getattr(link, "studio", False) is True:
            studio_publish(firmware=capability.decode("ascii"), heartbeat=link.hud,
                           nextion_confirmed=bool(panel_enabled and args.behavior_live))
        brightness = preferences.get("brightness")
        if args.behavior_live and type(brightness) is int and 20 <= brightness <= 100:
            link.request(f"BRIGHT {brightness}", {b"OK BRIGHT"})
        try:
            with link.heartbeat():
                if args.announce:
                    args.announce = False
                    play_reply(link, engine, "Sistema listo. Soy Yaku y estoy aquí para ayudarte.",
                               args, "sistema")
                run(link, args, recognizer, engine, llm)
        except KeyboardInterrupt:
            set_state(link, "IDLE")
            raise


def main():
    platform = local_config()
    if platform.get("context"):
        os.environ.setdefault("YAKU_OLLAMA_CONTEXT", str(platform["context"]))
    preferences = read_preferences()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default="COM8" if platform else None)
    parser.add_argument("--acoustic-profile", choices=PROFILES,
                        default=preferences.get("acoustic_profile", "interior"))
    parser.add_argument("--mic-processing", action="store_true",
                        help="Activa el procesamiento experimental del micrófono")
    parser.add_argument("--advanced-hmi", action="store_true",
                        help="Activa el catálogo ampliado para el TFT YakuInteractividad")
    parser.add_argument("--face2", action="store_true", help="Activa el TFT Yaku2")
    parser.add_argument("--legacy-behavior", action="store_true",
                        help="Mantiene el ciclo de reposo anterior")
    parser.add_argument("--model", default="small")
    parser.add_argument("--voice", default=preferences.get("voice", PIPER_VOICE))
    parser.add_argument("--fallback-voice", default=preferences.get("fallback_voice"))
    parser.add_argument("--speed", type=float, default=preferences.get("speed", 1))
    parser.add_argument("--pitch", type=int, help="Tono de Edge en Hz, entre -25 y +25")
    parser.add_argument("--volume", type=float, default=preferences.get("volume", 1.0))
    parser.add_argument("--gain", type=float, default=1.0)
    parser.add_argument("--demo", action="store_true", help="Prioriza el registro exacto del equipo")
    parser.add_argument("--announce", action="store_true")
    parser.add_argument("--desktop", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--wake-sensitivity", type=float,
                        default=preferences.get("wake_sensitivity", DEFAULT_WAKE))
    parser.add_argument("--vad-threshold", type=float, default=preferences.get("vad_threshold", .55))
    parser.add_argument("--silence-ms", type=int, default=preferences.get("silence_ms", 1000))
    parser.add_argument("--max-seconds", type=float, default=preferences.get("max_seconds", 12))
    parser.add_argument("--wait-seconds", type=float, default=7)
    parser.add_argument("--sleep-seconds", type=float, default=preferences.get("sleep_seconds", 12),
                        help="Segundos de pausa tras una respuesta antes de dormir")
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--llm-model", default=preferences.get("llm_model",
                        os.getenv("YAKU_LLM_MODEL", platform.get("model", DEFAULT_MODEL))))
    parser.add_argument("--keep-alive", default="10m")
    parser.add_argument("--history-turns", type=int, choices=range(1, 9), default=preferences.get("history_turns", 4))
    parser.add_argument("--predefined", action="store_true")
    parser.add_argument("--stream-test", type=float, metavar="SECONDS")
    parser.add_argument("--behavior-test", type=int, metavar="SECONDS",
                        help="Prueba autónoma con confirmaciones en PCM (mínimo 120 s)")
    args = parser.parse_args()
    if args.pitch is None:
        args.pitch = preferences.get("pitch", 0) if args.voice.endswith("Neural") else 0
    if not (0 <= args.wake_sensitivity <= 1 and 0.3 <= args.vad_threshold <= 0.9
            and 300 <= args.silence_ms <= 2500 and 3 <= args.max_seconds <= 25
            and 2 <= args.wait_seconds <= 20 and 5 <= args.sleep_seconds <= 3600
            and 0.75 <= args.speed <= 1.5
            and 0 <= args.volume <= 1 and .5 <= args.gain <= 2 and -25 <= args.pitch <= 25):
        parser.error("Sensibilidad, VAD, tiempos, velocidad de voz o volumen fuera de rango.")
    if args.stream_test is not None and not 1 <= args.stream_test <= 300:
        parser.error("--stream-test admite de 1 a 300 segundos.")
    if args.behavior_test is not None and (args.behavior_test < 120 or args.stream_test is not None
                                           or args.desktop or args.legacy_behavior):
        parser.error("--behavior-test requiere al menos 120 s, sin otros modos de prueba.")
    if args.desktop:
        desktop_state("preparando")
    recognizer = engine = llm = None
    try:
        if args.stream_test is None:
            llm = None if args.predefined else Ollama(args.llm_model, args.keep_alive)
            if llm:
                llm.temperature = preferences.get("temperature", .2)
                llm.response_tokens = preferences.get("response_tokens", 120)
                print(f"Preparando modelo local {llm.model}…", flush=True)
                llm.prepare()
            recognizer = Recognizer(args.model)
            engine = voice_engine(args.voice, args.pitch, fallback_voice=args.fallback_voice)
            Silero()
            if args.desktop:
                Knowledge().validate()
        if args.desktop:
            identity = DeviceIdentity(args.port, preferences.get("usb_serial"))
            previous_error = None

            def disconnected(exc):
                nonlocal previous_error
                detail = f"{type(exc).__name__}: {exc}"
                if detail != previous_error:
                    desktop_state("reconectando", code=type(exc).__name__)
                    behavior_log(f"reconectando: {detail}")
                    previous_error = detail

            def connect(link):
                nonlocal previous_error
                if read_preferences().get("usb_serial") != identity.usb_serial:
                    update_preferences(usb_serial=identity.usb_serial)
                previous_error = None
                link.studio = True
                studio_publish(model=args.llm_model if llm else None, port=link.serial.port,
                               baud=921600, started=time.time(), song=None, visual=None)
                try:
                    run_connected(link, args, read_preferences(), recognizer, engine, llm)
                finally:
                    if getattr(args, "player", None):
                        args.player.reset_audio()

            reconnect_sessions(identity, connect, lambda: read_preferences().get("stop"), disconnected)
        else:
            with open_link(args.port) as link:
                run_connected(link, args, preferences, recognizer, engine, llm)
    except KeyboardInterrupt:
        return 130
    except Exception as exc:
        if args.desktop:
            desktop_state("error", code=type(exc).__name__)
        print(f"Error de Yaku: {exc}", file=sys.stderr)
        if isinstance(exc, (ProtocolError, OSError)):
            behavior_log(f"error de enlace {type(exc).__name__}: {exc}")
            return 2
        behavior_log(f"error de ejecución {type(exc).__name__}: {exc}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
