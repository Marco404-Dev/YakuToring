"""Compare Spanish responses and latency on this laptop without using COM."""

import argparse
import json
from pathlib import Path

from yaku_llm import ConversationMemory, Ollama, OllamaError

MODELS = ("qwen2.5:3b", "qwen2.5:7b", "qwen2.5:14b", "llama3.2:3b", "gemma3:4b")
QUESTIONS = ("¿Qué es el oxígeno disuelto?", "¿Y cómo se mide?",
             "¿Cuál es el oxígeno disuelto actual de mi laguna?")


def benchmark(model):
    engine = Ollama(model)
    memory = ConversationMemory()
    rows = []
    try:
        for question in QUESTIONS:
            reply = engine.reply(memory.messages(question))
            memory.remember(question, reply.text)
            rows.append({"question": question, "answer": reply.text, "seconds": round(reply.seconds, 3),
                         "first_token": round(reply.first_token or 0.0, 3),
                         "load_seconds": round(reply.load_seconds, 3),
                         "tokens_per_second": round(reply.tokens_per_second, 2)})
        with engine._open("/api/ps") as response:
            processes = json.load(response).get("models", [])
        process = next((entry for entry in processes if entry.get("name") == model), {})
        return {"model": model, "resident_bytes": process.get("size"),
                "vram_bytes": process.get("size_vram"), "turns": rows}
    finally:
        with engine._open("/api/chat", {"model": model, "messages": [], "keep_alive": 0,
                                       "stream": False}) as response:
            response.read()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("models", nargs="*", default=MODELS)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    results = []
    for model in args.models:
        try:
            result = benchmark(model)
        except (OllamaError, OSError, ValueError) as exc:
            result = {"model": model, "error": str(exc)}
        results.append(result)
        print(json.dumps(result), flush=True)
        if args.output:
            args.output.write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n",
                                   encoding="utf-8")
    return int(any("error" in result for result in results))


if __name__ == "__main__":
    raise SystemExit(main())
