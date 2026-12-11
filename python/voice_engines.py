"""Local Spanish STT and configurable text-to-PCM adapters."""

import asyncio
import io
import os
from pathlib import Path
import time

RATE = 16000
MODELS = Path(__file__).resolve().parents[1] / ".voice-models"
PIPER_VOICE = "es_MX-ald-medium"
EDGE_VOICE = "es-MX-DaliaNeural"
LAURA_VOICE = "es_MX-laura-high"
VOICE_OPTIONS = {
    "es-PE-CamilaNeural": "Camila · Perú (Edge)",
    EDGE_VOICE: "Dalia · México (Edge)",
    "es-CO-SalomeNeural": "Salomé · Colombia (Edge)",
    LAURA_VOICE: "Laura · México (Piper)",
    PIPER_VOICE: "Ald · Voz actual (Piper)",
}


def voice_engine(voice, pitch=0, *, fallback=True, fallback_voice=None):
    if not voice.endswith("Neural"):
        if pitch:
            raise ValueError("Piper admite velocidad y volumen. Usa tono 0 con una voz local.")
        return PiperSynthesizer(voice)
    edge = EdgeSynthesizer(voice, pitch)
    if not fallback:
        return edge
    if fallback_voice is None:
        fallback_voice = (LAURA_VOICE if (MODELS / f"{LAURA_VOICE}.onnx").is_file()
                          and (MODELS / f"{LAURA_VOICE}.onnx.json").is_file() else PIPER_VOICE)
    return EdgeWithPiper(edge, PiperSynthesizer(fallback_voice), fallback_voice)


class NoSpeech(ValueError):
    """The captured clip is too quiet or has no reliable speech."""

    def __init__(self, message, raw=""):
        super().__init__(message)
        self.raw = raw


class Recognizer:
    def __init__(self, name="small", device="cpu"):
        from faster_whisper import WhisperModel

        self.model = WhisperModel(name, device=device,
                                  compute_type="int8" if device == "cpu" else "float16",
                                  cpu_threads=min(os.cpu_count() or 4, 6))

    def transcribe(self, pcm, *, vad=True, min_logprob=-1.2, hotwords=None):
        import numpy as np

        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
        if not samples.size or np.max(np.abs(samples)) < 0.003:
            raise NoSpeech("Grabación vacía o casi silenciosa.")
        started = time.perf_counter()
        segments, info = self.model.transcribe(
            samples, language="es", beam_size=3, vad_filter=vad,
            vad_parameters={"min_speech_duration_ms": 250, "min_silence_duration_ms": 350},
            condition_on_previous_text=False, hotwords=hotwords,
        )
        segments = list(segments)
        text = " ".join(segment.text.strip() for segment in segments
                        if segment.no_speech_prob < 0.65 and segment.avg_logprob > min_logprob).strip()
        elapsed = time.perf_counter() - started
        if not text or info.duration_after_vad < 0.25:
            raise NoSpeech(f"No detecté voz clara ({elapsed:.2f} s). Acércate al micrófono.",
                           "".join(segment.text for segment in segments).strip())
        return text, elapsed


class PiperSynthesizer:
    def __init__(self, voice=PIPER_VOICE, models=MODELS):
        from piper_tts import PiperVoice

        path = Path(voice)
        if path.suffix != ".onnx":
            path = models / f"{voice}.onnx"
        if not path.is_file() or not path.with_suffix(".onnx.json").is_file():
            raise FileNotFoundError(f"Falta el modelo Piper o su JSON: {path}")
        self.voice = PiperVoice.load(path)

    def synthesize(self, text, speed, volume):
        from piper_tts import SynthesisConfig

        config = SynthesisConfig(length_scale=1/speed, volume=0.78)
        chunks = self.voice.synthesize(text, syn_config=config)
        source = b"".join(chunk.audio_int16_bytes for chunk in chunks)
        return resample_pcm(source, self.voice.config.sample_rate, volume)


class EdgeSynthesizer:
    def __init__(self, voice=EDGE_VOICE, pitch=0):
        self.voice = voice
        self.pitch = pitch

    async def _download_sample(self, text, speed):
        import edge_tts

        engine = edge_tts.Communicate(text, self.voice, rate=f"{round((speed - 1)*100):+d}%",
                                      pitch=f"{self.pitch:+d}Hz", connect_timeout=5, receive_timeout=8)
        return await asyncio.wait_for(self._read_audio(engine), timeout=10)

    @staticmethod
    async def _read_audio(engine):
        return b"".join([part["data"] async for part in engine.stream() if part["type"] == "audio"])

    def synthesize(self, text, speed, volume):
        import av

        audio = asyncio.run(self._download_sample(text, speed))
        with av.open(io.BytesIO(audio), format="mp3") as container:
            pcm = convert_frames(container.decode(audio=0), volume)
        if not pcm:
            raise ValueError("Edge devolvió audio vacío.")
        return pcm


class EdgeWithPiper:
    def __init__(self, edge, piper, fallback_voice):
        self.edge = edge
        self.piper = piper
        self.fallback_voice = fallback_voice
        self.retry_at = 0.0
        self.used_fallback = False

    def synthesize(self, text, speed, volume):
        import aiohttp
        import av
        from edge_tts.exceptions import EdgeTTSException

        self.used_fallback = False
        if time.monotonic() >= self.retry_at:
            try:
                return self.edge.synthesize(text, speed, volume)
            except (aiohttp.ClientError, av.FFmpegError, EdgeTTSException, OSError, ValueError) as exc:
                self.retry_at = time.monotonic() + 30
                print(f"Edge no disponible ({type(exc).__name__}). Usando Piper {self.fallback_voice}.",
                      flush=True)
        self.used_fallback = True
        return self.piper.synthesize(text, speed, volume)


def resample_pcm(pcm, input_rate, volume):
    import av

    if not pcm:
        raise ValueError("El sintetizador devolvió audio vacío.")
    frames = (av.AudioFrame.from_ndarray(pcm_array(pcm), format="s16", layout="mono"),)
    frames[0].sample_rate = input_rate
    return convert_frames(frames, volume)


def pcm_array(pcm):
    import numpy as np

    return np.frombuffer(pcm, dtype="<i2").reshape(1, -1)


def convert_frames(frames, volume):
    import av
    import numpy as np

    resampler = av.AudioResampler(format="s16", layout="mono", rate=RATE)
    output = []
    for frame in frames:
        output.extend(resampler.resample(frame))
    output.extend(resampler.resample(None))
    return b"".join(np.rint(frame.to_ndarray() * volume).astype("<i2").tobytes() for frame in output)
