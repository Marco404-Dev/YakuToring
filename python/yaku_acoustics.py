"""PCM conditioning and digital input measures for Yaku."""

import numpy as np
from scipy import signal
from yaku_behavior import plain

RATE = 16000
PROFILES = {
    "silencioso": (0.28, 0.20, 110, 0.08),
    "interior": (1.0, 0.70, 90, 0.0),
    "exterior": (1.0, 0.65, 150, 0.36),
    "presentacion": (1.0, 0.50, 125, 0.20),
}


def acoustic_intent(text):
    words = plain(text).removeprefix("yaku ")
    for prefix in ("activa el perfil ", "cambia al perfil ", "perfil "):
        value = words.removeprefix(prefix)
        if words.startswith(prefix) and value in PROFILES:
            return value
    return None


def samples(pcm):
    return np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768


def pcm16(audio, ceiling=.70):
    return np.rint(np.clip(audio, -ceiling, ceiling) * 32767).astype("<i2").tobytes()


def db(value):
    return float(20 * np.log10(max(value, 1e-7)))


def rms(audio):
    return float(np.sqrt(np.mean(audio ** 2))) if audio.size else 0.


def metrics(pcm):
    raw = np.frombuffer(pcm, dtype="<i2")
    audio = samples(pcm)
    peak = float(np.max(np.abs(audio), initial=0))
    return {"rms_dbfs": db(rms(audio)), "peak_dbfs": db(peak),
            "clip_samples": int(np.count_nonzero((raw == -32768) | (raw == 32767)))}


class VadInput:
    def __init__(self):
        self.profile = None

    def process(self, pcm, profile):
        if profile == "interior":
            self.profile = None
            return pcm
        if profile != self.profile:
            self.sos = signal.butter(2, PROFILES[profile][2], "highpass", fs=RATE, output="sos")
            self.history = np.zeros((len(self.sos), 2))
            self.profile = profile
        audio, self.history = signal.sosfilt(self.sos, samples(pcm), zi=self.history)
        return pcm16(audio, 1)


def input_filter(pcm, profile, *, suppress=True):
    audio = samples(pcm)
    if len(audio) < 512:
        return pcm
    _, _, high_pass, suppression = PROFILES[profile]
    sos = signal.butter(2, high_pass, "highpass", fs=RATE, output="sos")
    audio = signal.sosfilt(sos, audio)
    if suppression and suppress:
        options = {"fs": RATE, "nperseg": 256, "noverlap": 128}
        _, _, spectrum = signal.stft(audio, **options)
        power = np.abs(spectrum) ** 2
        floor = np.quantile(power, .15, axis=1, keepdims=True)
        gain = 1 - suppression * np.minimum(1, floor / (power + 1e-10))
        _, audio = signal.istft(spectrum * gain, **options)
        audio = audio[:len(pcm)//2]
    active = np.abs(audio)
    # Apply a bounded utterance gain only if foreground clearly rises above the floor.
    if np.quantile(active, .95) > max(.006, np.quantile(active, .3) * 4):
        audio *= np.clip(.10 / max(np.quantile(active, .95), .001), .65, 2.0)
    return pcm16(audio, .95)


def voice_eq(pcm, profile):
    if profile == "interior":
        return pcm
    audio = samples(pcm)
    if not audio.size:
        return pcm
    _, _, cutoff, presence = PROFILES[profile]
    high = signal.sosfilt(signal.butter(2, cutoff, "highpass", fs=RATE, output="sos"), audio)
    mid = signal.sosfilt(signal.butter(2, (950, 3900), "bandpass", fs=RATE, output="sos"), audio)
    return pcm16(high + presence * mid, .97)
