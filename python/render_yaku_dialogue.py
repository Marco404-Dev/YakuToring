"""Generate Camila's preview scenes with word boundaries."""
import asyncio
import json
from pathlib import Path

import edge_tts
import av
import numpy as np
from scipy import signal

from yaku_preview_envelopes import levels
from voice_engines import convert_frames

OUT = Path(__file__).resolve().parents[1] / "assets/yaku-2"
SCENES = {
    "saludo": ("Saludo alegre", "¡Hola! Qué alegría verte. ¿Descubrimos algo nuevo hoy?", "Feliz", "+4Hz"),
    "ciencia": ("Explicación científica", "El oxígeno disuelto es el oxígeno presente en el agua. Su concentración suele disminuir cuando aumenta la temperatura.", "Concentrada", "+0Hz"),
    "chiste": ("Chiste", "¿Qué le dijo una gota a otra? ¡Nos vemos en el agua!", "Traviesa", "+3Hz"),
    "gracias": ("Agradecimiento", "¡Gracias! Me alegra que te haya servido. Y gracias por decírmelo.", "Sonrojada", "+3Hz"),
    "sorpresa": ("Sorpresa", "¿En serio? ¡Eso sí que no me lo esperaba!", "Sorprendida", "+5Hz"),
    "preocupacion": ("Preocupación", "Eso merece atención. Antes de sacar conclusiones, revisemos la muestra y las condiciones de la medición.", "Preocupada", "-3Hz"),
    "despedida": ("Despedida", "Hasta luego. Que tengas un buen día. Aquí estaré cuando me necesites.", "Agradecida", "-2Hz"),
    "cotidiana": ("Conversación cotidiana", "Claro, podemos conversar un rato. ¿Qué has hecho hoy?", "Atenta", "+0Hz"),
}


def pitch_track(path):
    """Relative pitch contour for small eye movements, neutral in unvoiced frames."""
    with av.open(str(path)) as source:
        pcm = convert_frames(source.decode(audio=0), 1)
    samples = np.frombuffer(pcm, dtype="<i2").astype(float) / 32768
    pitches = []
    for offset in range(0, len(samples), 320):
        frame = samples[max(0, offset-160):offset+480]
        if len(frame) < 480 or np.std(frame) < .012:
            pitches.append(0)
            continue
        frame = (frame-frame.mean()) * np.hanning(len(frame))
        correlation = signal.correlate(frame, frame, mode="full")[len(frame)-1:]
        candidates, _ = signal.find_peaks(correlation[36:160], height=.47*correlation[0])
        best = candidates[np.argmax(correlation[candidates+36])] if candidates.size else None
        pitches.append(16000/(best+36) if best is not None else 0)
    pitches = np.asarray(pitches)
    voiced = pitches > 0
    if not voiced.any():
        return pitches.tolist()
    pitches[voiced] = np.clip(np.log2(pitches[voiced]/np.median(pitches[voiced]))*2,-1,1)
    return np.round(pitches, 3).tolist()


async def generate(key, metadata, gate):
    title, text, pose, pitch = metadata
    audio = OUT / f"camila-{key}.mp3"
    temporary = audio.with_suffix(".part")
    words = []
    async with gate:
        stream = edge_tts.Communicate(text, "es-PE-CamilaNeural", boundary="WordBoundary", pitch=pitch)
        with temporary.open("wb") as output:
            async for item in stream.stream():
                if item["type"] == "audio":
                    output.write(item["data"])
                elif item["type"] == "WordBoundary":
                    words.append([round(item["offset"] / 10_000_000, 3),
                                  round(item["duration"] / 10_000_000, 3), item["text"]])
        if not words or not temporary.stat().st_size:
            raise RuntimeError(f"Camila no devolvió audio y marcas para {key}")
        temporary.replace(audio)
    return key, {"title": title, "text": text, "pose": pose, "file": audio.name,
                 "words": words, "levels": levels(audio), "pitch": pitch_track(audio)}


async def main():
    gate = asyncio.Semaphore(3)
    scenes = dict(await asyncio.gather(*(generate(key, meta, gate) for key, meta in SCENES.items())))
    (OUT / "dialogue.js").write_text("window.yakuDialogue = " + json.dumps(
        scenes, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    for key, scene in scenes.items():
        print(key, len(scene["words"]), len(scene["levels"]) / 50)


if __name__ == "__main__":
    asyncio.run(main())
