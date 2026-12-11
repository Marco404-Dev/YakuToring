"""Check the installed Yaku 2.0 status panel over its normal COM link."""

import argparse
import time

import numpy as np

from gota_audio import expect, play, wait_idle
from gota_link import change_baud, enable_advanced_panel, open_link, set_state, show_visual
from voice_engines import LAURA_VOICE, PiperSynthesizer
from yaku_music import blocks, songs
from yaku_stream import AudioStream


def hud_value(link, name, values):
    return int(link.request(f"HUD {name}", {f"OK HUD VALUE {n}".encode() for n in values}).split()[-1])


def check_music(link):
    path = songs()[0]
    link.request(f"TITLE {path.stem}", {b"OK TITLE"})
    with link.writer:
        link.request("AUDIO MUSIC", {b"OK MUSIC 512"})
        try:
            for index, pcm in enumerate(blocks(path)):
                expect(link, "BLOCK")
                if index == 8:
                    link.serial.write(b"S")
                    expect(link, "OK HUD VALUE 6")
                    expect(link, "BLOCK")
                    print("Indicador Música confirmado durante la reproducción.", flush=True)
                if index == 48:
                    break
                quiet = (np.frombuffer(pcm, dtype="<i2") * .25).astype("<i2")
                link.serial.write(b"D" + quiet.tobytes())
        finally:
            link.serial.write(b"Q")
        expect(link, "OK MUSIC DONE")
    wait_idle(link)


def check(port):
    with open_link(port) as link:
        link.request("CAPS", {b"OK CAPS BEHAVIOR4"})
        change_baud(link, 921600)
        enable_advanced_panel(link, face2=True)
        link.hud = link.request("HUD ON", {b"OK HUD"}) == b"OK HUD"
        with link.heartbeat():
            for visual in range(71):
                show_visual(link, visual)
            for state, code in (
                ("IDLE", 1), ("LISTENING", 2), ("THINKING", 3),
                ("SPEAKING", 4), ("PELOTA", 5), ("SLEEP", 7),
            ):
                set_state(link, state)
                time.sleep(.2)
                hud_value(link, "STATE", [code])
                print(f"Indicador confirmado por la Nextion: {state}", flush=True)
            set_state(link, "LISTENING")
            with link.writer, AudioStream(link) as stream:
                for _ in range(64):
                    stream.next()
            peak_level = hud_value(link, "LEVEL", range(19))
            print(f"Onda actual del INMP441: nivel {peak_level}/18, "
                  f"{stream.sequence} tramas PCM verificadas.", flush=True)
            link.request("FACE B", {b"OK FACE"})
            voice = PiperSynthesizer(LAURA_VOICE)
            play(link, voice.synthesize("Yaku está lista para ayudarte.", 1, .4), lips=True)
            wait_idle(link)
            check_music(link)
        time.sleep(3.5)
        hud_value(link, "STATE", [0])
        print("Heartbeat interrumpido: la Nextion confirmó Desconectada.", flush=True)
        with link.heartbeat():
            time.sleep(.65)
            hud_value(link, "STATE", [1])
            print("Heartbeat reanudado: la Nextion confirmó En reposo.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default="COM8")
    check(parser.parse_args().port)
