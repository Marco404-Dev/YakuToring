import io
import struct
import sys
from threading import Event
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch
import zlib

PYTHON_DIR = Path(__file__).resolve().parents[1] / "python"
with patch.object(sys, "path", [str(PYTHON_DIR), *sys.path]):
    import yaku_listen as yaku
    from yaku_listen import Phase, WAKE_ONLY, farewell, wake_remainder, wait_question
    from yaku_stream import AudioStream, Segmenter


class StreamTest(unittest.TestCase):
    def test_crc_and_sequence(self):
        pcm = b"\xff\n" * 512
        payload = struct.pack("<I", 0) + pcm
        packet = b"YPCM" + payload + struct.pack("<I", zlib.crc32(payload))
        end = struct.pack("<4sII", b"YEND", 1, 0)
        link = Mock()
        for damaged, expected in [(False, None), (True, "CRC incorrecto")]:
            with self.subTest(damaged=damaged):
                wire = bytearray(packet + end)
                if damaged:
                    wire[20] ^= 1
                link.serial.read = io.BytesIO(wire).read
                link.serial.write = len
                stream = AudioStream(link)
                stream._receive()
                if expected:
                    self.assertIn(expected, str(stream.error))
                else:
                    self.assertTrue(stream.ended)
                    self.assertIsNone(stream.error)
                    self.assertEqual(stream.next(), pcm)

    def test_vad_keeps_pre_roll_and_ends_on_pause(self):
        detector = Segmenter(0.55, 320, 10)
        frames = [bytes([i]) * 1024 for i in range(32)]
        for frame in frames[:8]:
            self.assertIsNone(detector.feed(frame, 0.1))
        for frame in frames[8:20]:
            self.assertIsNone(detector.feed(frame, 0.9))
        for frame in frames[20:29]:
            self.assertIsNone(detector.feed(frame, 0.1))
        self.assertEqual(detector.feed(frames[29], 0.1), b"".join(frames[1:25]))

    def test_touch_packet_preserves_pcm_and_sequence(self):
        pcm = bytes(1024)
        header = struct.pack("<4sI", b"YTCH", 0)
        end = struct.pack("<4sII", b"YEND", 1, 0)
        link = Mock()
        link.serial.write = len
        link.serial.read = io.BytesIO(
            header + pcm + struct.pack("<I", zlib.crc32(header + pcm)) + end).read
        stream = AudioStream(link)
        stream._receive()
        self.assertIsNone(stream.error)
        self.assertEqual(stream.next(), pcm)
        self.assertTrue(stream.touched)
        self.assertTrue(stream.ended)

    def test_nextion_confirmation_with_touch_and_pcm(self):
        pcm = bytes(1024)
        header = struct.pack("<4sI", b"YAT5", 0)
        end = struct.pack("<4sII", b"YEND", 1, 0)
        link = Mock()
        link.serial.write = len
        link.serial.read = io.BytesIO(
            header + pcm + struct.pack("<I", zlib.crc32(header + pcm)) + end).read
        stream = AudioStream(link)
        stream._receive()
        self.assertEqual(stream.next(), pcm)
        self.assertEqual(stream.confirmation, b"5")
        self.assertTrue(stream.touched)
        self.assertEqual(stream.face("HAPPY", confirm=True), b"e")

    def test_nextion_advanced_coordinates_and_confirmation(self):
        pcm = bytes(1024)
        header = struct.pack("<4sI", b"YXYA", 0)
        location = struct.pack("<HH", 448, 27)
        end = struct.pack("<4sII", b"YEND", 1, 0)
        link = Mock()
        link.serial.write = len
        link.serial.read = io.BytesIO(
            header + pcm + location + struct.pack("<I", zlib.crc32(header + pcm + location)) + end).read
        stream = AudioStream(link)
        stream._receive()
        self.assertEqual(stream.next(), pcm)
        self.assertEqual(stream.confirmation, b"A")
        self.assertEqual(stream.touch_point, (448, 27))
        self.assertEqual(yaku.touch_action(stream.touch_point, "PELOTA"), "wake")
        self.assertEqual(yaku.touch_action((380, 110), "BURBUJAS"), "IDLE")
        self.assertEqual(stream.face("BURBUJAS", confirm=True), b"j")

    def test_wake_phrase_requires_prefix_and_supports_following_words(self):
        self.assertEqual(wake_remainder("¡Hola, Yaku! ¿Cómo estás?", 0.55), "Cómo estás?")
        self.assertIsNone(wake_remainder("Dijeron hola Yaku.", 0.55))
        self.assertIsNone(wake_remainder("Hola, yacu.", 0.4))
        self.assertEqual(wake_remainder("Hola, yacu.", 0.55), "")
        self.assertEqual(wake_remainder("Hola, yacu.", 0.8), "")
        self.assertEqual(wake_remainder("¡Hola!", 0.55), "")
        self.assertIsNone(wake_remainder("Hola, buenas tardes", 0.55))

    def test_passive_wake_keeps_640_ms_and_admits_short_voiced_bursts(self):
        from yaku_wake import DEFAULT_WAKE, wake_segmenter_options

        detector = Segmenter(max_seconds=12, **wake_segmenter_options(DEFAULT_WAKE, .55, 1000))
        self.assertEqual(detector.pre_roll.maxlen, 20)
        for _ in range(20):
            detector.feed(b"p", 0.0)
        for _ in range(5):
            self.assertIsNone(detector.feed(b"v", .5))
        for _ in range(detector.pause_frames - 1):
            self.assertIsNone(detector.feed(b"s", 0.0))
        self.assertEqual(detector.feed(b"s", 0.0), b"p" * 18 + b"v" * 5 + b"s" * 5)

    def test_combined_and_separate_questions(self):
        args = SimpleNamespace(vad_threshold=0.55, silence_ms=320, max_seconds=8,
                               wake_sensitivity=0.55, wait_seconds=7)
        frame = bytes(1024)
        for standalone in (False, True):
            with self.subTest(standalone=standalone):
                stream, vad, recognizer = Mock(), Mock(), Mock()
                stream.next.return_value = frame
                vad.probability.side_effect = iter(([0.9]*12 + [0]*10)*2)
                transcript = "Hola Yaku" if standalone else "Hola Yaku, ¿cómo estás?"
                recognizer.transcribe.return_value = (transcript, 0.3)
                result = wait_question(stream, recognizer, vad, args)
                stream.listening.assert_not_called()
                if standalone:
                    self.assertIs(result, WAKE_ONLY)
                    self.assertEqual(wait_question(stream, recognizer, vad, args, phase=Phase.LISTENING),
                                     frame * 17)
                else:
                    self.assertEqual(result, ("cómo estás?", 0.3))

    def test_farewell_requires_an_explicit_phrase(self):
        self.assertTrue(farewell("¡Gracias, Yaku!"))
        self.assertTrue(farewell("Hasta luego"))
        self.assertTrue(farewell("Eso es todo"))
        self.assertFalse(farewell("¿En qué casos puedo decir hasta luego?"))

    def test_acknowledgement_before_follow_up_and_scoped_memory(self):
        link, recognizer, engine, llm = Mock(), Mock(), Mock(), Mock()
        llm.reply.return_value = SimpleNamespace(text="Se mide con una sonda.", seconds=1,
                                                 first_token=0.1, tokens_per_second=50)
        recognizer.transcribe.side_effect = [
            ("¿Qué es el oxígeno disuelto?", 0.3), ("¿Y cómo se mide?", 0.4),
        ]
        args = SimpleNamespace(once=False, history_turns=2)
        link.conversation_hud = True
        with (
            patch.object(yaku, "AudioStream") as stream,
            patch.object(yaku, "Silero"),
            patch.object(yaku, "set_state") as state,
            patch.object(yaku.time, "sleep"),
            patch.object(yaku, "evidence_messages", side_effect=lambda messages, _: messages),
            patch.object(yaku, "wait_question", side_effect=[WAKE_ONLY, b"one!", b"two!",
                                                          ("Hasta luego", 0.2), KeyboardInterrupt]) as listen,
            patch.object(yaku, "play_reply") as play,
        ):
            with self.assertRaises(KeyboardInterrupt):
                yaku.run(link, args, recognizer, engine, llm)
        self.assertEqual(play.call_args_list[0].args[2], "¡Hola! ¿Qué necesitas?")
        self.assertEqual(play.call_args_list[-1].args[-1], "despedida")
        self.assertEqual([call.kwargs["phase"] for call in listen.call_args_list],
                         [Phase.SLEEP, Phase.LISTENING, Phase.IDLE, Phase.IDLE, Phase.SLEEP])
        self.assertEqual([call.args[1] for call in state.call_args_list],
                         ["SLEEP", "HAPPY", "LISTENING", "THINKING", "LISTENING",
                          "THINKING", "LISTENING", "THINKING", "HAPPY", "SLEEP"])
        self.assertEqual([call.args[0] for call in link.request.call_args_list],
                         ["HUD FLOW 1", "HUD FLOW 2", "HUD FLOW 3", "HUD FLOW 2",
                          "HUD FLOW 3", "HUD FLOW 2", "HUD FLOW 3", "HUD FLOW 4", "HUD FLOW 1"])
        second_context = llm.reply.call_args.args[0]
        self.assertEqual(second_context[1]["content"], "¿Qué es el oxígeno disuelto?")
        self.assertEqual(stream.return_value.__exit__.call_count, 5)

    def test_christmas_music_bypasses_llm_after_wake(self):
        link, llm, player = Mock(), Mock(), Mock()
        player.perform.return_value = None
        args = SimpleNamespace(once=False, history_turns=2)
        with (patch.object(yaku, "Player", return_value=player),
              patch.object(yaku, "AudioStream"),
              patch.object(yaku, "Silero"),
              patch.object(yaku, "set_state"),
              patch.object(yaku, "wait_question", side_effect=[
                  ("¿Puedes poner música navideña, por favor?", .4), KeyboardInterrupt,
              ])):
            with self.assertRaises(KeyboardInterrupt):
                yaku.run(link, args, Mock(), Mock(), llm)
        self.assertEqual(player.perform.call_args.args[1], yaku.MusicCommand("christmas"))
        llm.reply.assert_not_called()

    def test_unified_transcripts_keep_voice_and_web_in_shared_context(self):
        link, llm, recognizer = Mock(), Mock(), Mock()
        link.studio = True
        args = SimpleNamespace(once=False, history_turns=4, wake_sensitivity=.55)
        llm.reply.return_value = SimpleNamespace(text="Respuesta de prueba", seconds=.2,
                                                 first_token=.1, tokens_per_second=10)
        recognizer.transcribe.side_effect = [("¿Qué es un humedal?", .2), ("¿Y cómo se mide?", .2)]
        entries = iter([None, b"pcm1", {"action": "chat", "text": "¿Y su fauna?", "id": "web"}, b"pcm2"])

        def feed(*_, **__):
            try:
                item = next(entries)
            except StopIteration:
                raise KeyboardInterrupt from None
            return yaku.wake_result("¡Hola, Yacu!", .1, args, None) if item is None else item

        with (patch.object(yaku, "AudioStream"), patch.object(yaku, "Silero"),
              patch.object(yaku, "set_state"), patch.object(yaku, "studio_publish"),
              patch.object(yaku, "studio_complete"), patch.object(yaku, "studio_cancelled", return_value=False),
              patch.object(yaku, "read_preferences", return_value={}),
              patch.object(yaku, "evidence_messages", side_effect=lambda messages, _: messages),
              patch.object(yaku, "wait_question", side_effect=feed),
              patch.object(yaku, "chat_event") as event,
              patch.object(yaku, "play_reply") as play):
            with self.assertRaises(KeyboardInterrupt):
                yaku.run(link, args, recognizer, Mock(), llm)
        self.assertEqual([call.args for call in event.call_args_list],
                         [("mic", "¡Hola, Yacu!"), ("mic", "¿Qué es un humedal?"),
                          ("web", "¿Y su fauna?"), ("mic", "¿Y cómo se mide?")])
        self.assertEqual(play.call_args_list[0].args[-1], "confirmación")
        self.assertEqual(play.call_count, 4)
        context = llm.reply.call_args.args[0]
        self.assertIn({"role": "user", "content": "¿Qué es un humedal?"}, context)
        self.assertIn({"role": "user", "content": "¿Y su fauna?"}, context)

    def test_touch_while_sleeping_and_ignored_in_active_conversation(self):
        args = SimpleNamespace(vad_threshold=.55, silence_ms=320, max_seconds=8,
                               wake_sensitivity=.55, wait_seconds=2, sleep_seconds=.064)
        stream, vad, recognizer = Mock(), Mock(), Mock()
        stream.next.return_value = bytes(1024)
        stream.touched = True
        vad.probability.return_value = 0
        self.assertIs(wait_question(stream, recognizer, vad, args), WAKE_ONLY)
        self.assertIsNone(wait_question(stream, recognizer, vad, args, phase=Phase.IDLE))
        self.assertEqual(stream.next.call_count, 3)
        recognizer.transcribe.assert_not_called()

    def test_touch_coalesces_with_wake_phrase_and_preserves_question(self):
        args = SimpleNamespace(vad_threshold=.55, silence_ms=320, max_seconds=8,
                               wake_sensitivity=.55, wait_seconds=7)
        stream, vad, recognizer = Mock(), Mock(), Mock()
        frame = bytes(1024)
        stream.touched = False

        def capture():
            stream.touched = stream.next.call_count == 8
            return frame

        stream.next.side_effect = capture
        vad.probability.side_effect = [0.9] * 12 + [0] * 10
        recognizer.transcribe.return_value = ("Hola Yaku, ¿cómo va el proyecto?", .3)
        self.assertEqual(wait_question(stream, recognizer, vad, args), ("cómo va el proyecto?", .3))
        recognizer.transcribe.assert_called_once()

    def test_autonomous_animation_yields_to_touch(self):
        behavior = yaku.Behavior(0)
        behavior.activity = "alegria"
        behavior.until = 100
        args = SimpleNamespace(vad_threshold=.55, silence_ms=320, max_seconds=8,
                               wake_sensitivity=.55, wait_seconds=7, behavior=behavior,
                               passive_face="IDLE")
        stream, vad, recognizer = Mock(), Mock(), Mock()

        def capture():
            stream.touched = stream.next.call_count == 2
            return bytes(1024)

        stream.next.side_effect = capture
        vad.probability.return_value = 0
        with (patch.object(yaku.time, "monotonic", return_value=25),
              patch.object(yaku, "behavior_log")):
            result = wait_question(stream, recognizer, vad, args, phase=Phase.AUTONOMOUS)
        self.assertIs(result, WAKE_ONLY)
        stream.face.assert_called_once_with("HAPPY")
        self.assertEqual(behavior.interrupted, "alegria")

    def test_plan_advances_during_continuous_vad_and_slow_whisper(self):
        behavior = yaku.Behavior(0)
        args = SimpleNamespace(vad_threshold=.55, silence_ms=320, max_seconds=.32,
                               wake_sensitivity=.55, wait_seconds=7, behavior=behavior,
                               passive_face="IDLE")
        stream, vad, recognizer = Mock(), Mock(), Mock()
        decoding, release = Event(), Event()

        def decode(*_):
            decoding.set()
            if not release.wait(2):
                raise TimeoutError("La prueba no liberó Whisper.")
            return "ruido", .8

        def capture():
            frame = stream.next.call_count
            stream.touched = False
            if frame == 20:
                self.assertTrue(decoding.wait(1))
                behavior.activity = "alegria"
                behavior.until = 100
            if frame == 21:
                self.assertEqual(behavior.started, 0)
                self.assertIn(unittest.mock.call("HAPPY"), stream.face.call_args_list)
                release.set()
                raise KeyboardInterrupt
            return bytes(1024)

        vad.probability.return_value = .95
        stream.next.side_effect = capture
        with (patch.object(yaku.time, "monotonic", side_effect=lambda: 25 if stream.next.call_count >= 20 else 1),
              patch.object(yaku, "decode", side_effect=decode), patch.object(yaku, "behavior_log")):
            with self.assertRaises(KeyboardInterrupt):
                wait_question(stream, recognizer, vad, args, phase=Phase.AUTONOMOUS)
