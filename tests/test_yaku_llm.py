import io
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

PYTHON_DIR = Path(__file__).resolve().parents[1] / "python"
with patch.object(sys, "path", [str(PYTHON_DIR), *sys.path]):
    from yaku_llm import ConversationMemory, Ollama, OllamaError


class OllamaTest(unittest.TestCase):
    def test_history_is_bounded_and_reset(self):
        memory = ConversationMemory(turns=2)
        for question in ("primera", "segunda", "tercera"):
            memory.remember(question, "respuesta")
        self.assertEqual([message["content"] for message in memory.messages("otra")[1:]],
                         ["segunda", "respuesta", "tercera", "respuesta", "otra"])
        memory.clear()
        self.assertEqual(len(memory.messages("nueva")), 2)

    def test_stream_joins_content_and_measures_model(self):
        events = [{"message": {"content": "Se mide "}}, {"message": {"content": "con una sonda."}},
                  {"done": True, "eval_count": 8, "eval_duration": 200_000_000}]
        wire = b"".join(json.dumps(event).encode() + b"\n" for event in events)
        client = Ollama("qwen2.5:7b")
        with patch.object(client, "_open", return_value=io.BytesIO(wire)) as open_response:
            reply = client.reply(ConversationMemory().messages("¿Cómo se mide?"))
        self.assertEqual(reply.text, "Se mide con una sonda.")
        self.assertEqual(reply.tokens_per_second, 40)
        self.assertTrue(open_response.call_args.args[1]["stream"])

    def test_incomplete_stream_and_cloud_rejected(self):
        with self.assertRaises(OllamaError):
            Ollama("qwen3:cloud")
        client = Ollama()
        with patch.object(client, "_open", return_value=io.BytesIO(b'{"message":{"content":"hola"}}\n')):
            with self.assertRaises(OllamaError):
                client.reply([])
