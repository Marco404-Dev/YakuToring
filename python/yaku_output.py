"""Agent-owned Windows PCM sink and gain routing."""
from queue import Queue
from threading import Thread

import numpy as np

from yaku_volume import read_preferences


def route(prefs=None):
    return (read_preferences() if prefs is None else prefs).get("audio_output", "yaku")


def scale(pcm, gain):
    gain = min(1., max(0., gain))
    if gain == 1.:
        return pcm
    return (np.frombuffer(pcm, dtype="<i2") * gain).astype("<i2").tobytes()


class LaptopSink:
    def __init__(self):
        import sounddevice
        output = read_preferences().get("windows_audio_device", -1)
        self.stream = sounddevice.RawOutputStream(samplerate=16000, channels=1, dtype="int16",
                                                  latency="low", blocksize=512,
                                                  device=None if output == -1 else output)
        self.queue = Queue(maxsize=8)
        self.error = None
        self.thread = Thread(target=self._play, daemon=True)

    def __enter__(self):
        self.stream.start()
        self.thread.start()
        return self

    def _play(self):
        while (item := self.queue.get()) is not None:
            if self.error is None:
                try:
                    self.stream.write(item)
                except Exception as exc:
                    self.error = exc

    def write(self, pcm, *, block=True):
        self.queue.put(pcm, block=block, timeout=2 if block else None)

    def __exit__(self, *_):
        try:
            self.queue.put(None, timeout=2)
            self.thread.join(3)
        finally:
            if self.thread.is_alive():
                self.stream.abort()
            else:
                self.stream.stop()
            self.stream.close()


def voice_on_laptop(pcm, gain, *, cancelled=lambda: False):
    with LaptopSink() as sink:
        for position in range(0, len(pcm), 1024):
            if cancelled():
                return
            sink.write(scale(pcm[position:position+1024], gain))
        if sink.error:
            raise RuntimeError(str(sink.error))
