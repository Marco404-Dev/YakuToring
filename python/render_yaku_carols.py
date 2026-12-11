"""Create original synthesized music-box arrangements of six traditional melodies."""

from math import exp
from pathlib import Path
import re
import wave

import numpy as np

ROOT = Path(__file__).resolve().parents[1] / "assets/music"
RATE = 16000
# A suffix after ':' is the note length in beats. Primes mark the upper octave.
CAROLS = {
    "Jingle Bells": (128, "E E E:2 E E E:2 E G C D E:4 F F F F F E E E E D D E D:2 G:2 "
                     "E E E:2 E E E:2 E G C D E:4 F F F F F E E E G G F D C:4"),
    "Noche de paz": (90, "G:1.5 A:.5 G:1 E:3 G:1.5 A:.5 G E:3 D':2 D' B:3 C':2 C' G:3 "
                    "A:2 A C':1.5 B:.5 A G:1.5 A:.5 G E:3 A:2 A C':1.5 B:.5 A G:1.5 A:.5 G E:3 "
                    "D':2 D' F':1.5 D':.5 B C':3 E':3 C' G E G:1.5 F:.5 D C:4"),
    "Deck the Halls": (130, "G:1.5 F:.5 E D C D E C D:.5 E:.5 F:.5 D:.5 E:1.5 D:.5 C:2 "
                       "G:1.5 F:.5 E D C D E C D:.5 E:.5 F:.5 D:.5 E:1.5 D:.5 C:2 "
                       "D:1.5 E:.5 F D E:1.5 F:.5 G D E:.5 F#:.5 G A B C':2 "
                       "C':1.5 B:.5 A G F E D C D:.5 E:.5 F:.5 D:.5 E:1.5 D:.5 C:4"),
    "We Wish You a Merry Christmas": (122, "G C' C':.5 D':.5 C':.5 B:.5 A:2 A D' D':.5 E':.5 D':.5 C':.5 B:2 G "
                                      "E' E':.5 F':.5 E':.5 D':.5 C':2 A G A D' B C':3 "
                                      "G C':2 C' C' B:2 B C' B A G D':2 E' D' C' G G G A D' B C':3"),
    "Joy to the World": (124, "C':2 B:1.5 A:.5 G:2 F:2 E:1.5 D:.5 C:3 G A:3 A B:3 B C':4 "
                         "C' C' B A G G:1.5 F:.5 E C' C' B A G G:1.5 F:.5 E E E E E:.5 F:.5 G:2 "
                         "F:.5 E:.5 D D D D D:.5 E:.5 F:2 E:.5 D:.5 C C' A G F E F E D C:4"),
    "O Christmas Tree": (105, "G C' C' C':1.5 D':.5 E' E':1.5 E':.5 D' E' F' B D' C':2 "
                          "G C' C' C':1.5 D':.5 E' E':1.5 E':.5 D' E' F' B D' C':2 "
                          "G' G' E' A':1.5 G':.5 G' F' F' F' F':1.5 E':.5 E' D':2 "
                          "G C' C' C':1.5 D':.5 E' E':1.5 E':.5 D' E' F' B D' C':4"),
}
PITCH = dict(zip(("C", "D", "E", "F", "F#", "G", "A", "B"), (60, 62, 64, 65, 66, 67, 69, 71)))


def synthesize(tempo, melody):
    score = [(re.fullmatch(r"([A-G]#?)('?)", token.split(":")[0]),
              float(token.partition(":")[2] or 1)) for token in melody.split()]
    beat = 60 / tempo
    total = np.zeros(round((sum(length for _, length in score) * beat + .7) * RATE))
    position = 0.
    for index, (note, length) in enumerate(score):
        midi = PITCH[note[1]] + (12 if note[2] else 0)
        hz = 440 * exp((midi - 69) * np.log(2) / 12)
        span = round((min(length * beat, .9) + .25) * RATE)
        t = np.arange(span) / RATE
        attack = np.minimum(t / .009, 1)
        tail = np.exp(-3.0 * t) * np.minimum((span / RATE - t) / .16, 1)
        lead = sum(weight * np.sin(2 * np.pi * hz * harmonic * t)
                   for harmonic, weight in ((1, .18), (2, .050), (3, .022)))
        bass = .075 * np.sin(np.pi * hz * t) if index % 3 == 0 else 0
        start = round(position * RATE)
        total[start:start + span] += (lead + bass) * attack * tail
        position += length * beat
    return np.rint(total * 24000).astype("<i2").tobytes()


def main():
    ROOT.mkdir(exist_ok=True)
    for title, (tempo, melody) in CAROLS.items():
        with wave.open(str(ROOT / f"{title}.wav"), "wb") as output:
            output.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            output.writeframes(synthesize(tempo, melody))


if __name__ == "__main__":
    main()
