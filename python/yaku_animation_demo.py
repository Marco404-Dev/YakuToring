"""Demostración de estados instalados, laboratorio visual y sincronización labial."""

import argparse
import sys
import time

from gota_link import open_link, change_baud, enable_advanced_panel, set_state
from gota_voice import play_reply
from render_yaku_autonomy import PROTOTYPES
from test_gota_states import ProtocolError, STATES
from voice_engines import LAURA_VOICE, voice_engine
from yaku_behavior import Behavior
from yaku_panel import ANIMATIONS

CATEGORIES = {
    "basica": ("STARTUP", "IDLE", "LISTENING", "THINKING", "SPEAKING", "SLEEP"),
    "emocional": ("HAPPY",),
    "sistema": ("ERROR", "ALERT"),
    "autonoma": ("PELOTA", "BURBUJAS", "PLANTA", "SUENO"),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port")
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--list", action="store_true")
    action.add_argument("--state", type=str.upper, choices=tuple(STATES) + tuple(ANIMATIONS))
    action.add_argument("--all", action="store_true")
    action.add_argument("--simulate", action="store_true")
    action.add_argument("--lips", action="store_true")
    parser.add_argument("--category", choices=CATEGORIES)
    parser.add_argument("--advanced-hmi", action="store_true")
    parser.add_argument("--voice", default=LAURA_VOICE)
    parser.add_argument("--hold", type=float, default=4.0,
                        help="Segundos para observar cada estado (0.5 a 30)")
    args = parser.parse_args()
    if not .5 <= args.hold <= 30:
        parser.error("--hold admite de 0.5 a 30 segundos.")
    selected = (CATEGORIES[args.category] if args.category else
                tuple(STATES) + CATEGORIES["autonoma"])
    if args.list:
        for state in selected:
            print(state, "TFT" if state in STATES else PROTOTYPES[state.lower()][0] + " (galería)")
        return 0
    if args.simulate:
        behavior = Behavior(0)
        for second in range(0, 321, 5):
            print(second, behavior.tick(second), behavior.activity or "")
            if second in {90, 190}:
                behavior.interrupt()
                print("Interrupción simulada", behavior.interrupted)
        return 0
    try:
        with open_link(args.port) as link:
            try:
                if args.advanced_hmi:
                    link.request("CAPS", {b"OK CAPS BEHAVIOR3", b"OK CAPS BEHAVIOR4"})
                    enable_advanced_panel(link)
                if args.lips:
                    change_baud(link, 921600)
                    link.request("CAPS", {b"OK CAPS BEHAVIOR1", b"OK CAPS BEHAVIOR2",
                                          b"OK CAPS BEHAVIOR3", b"OK CAPS BEHAVIOR4"})
                    args.speed, args.volume, args.behavior_live = 1, .7, True
                    args.behavior = Behavior(0, {"lip_sync": True})
                    play_reply(link, voice_engine(args.voice, fallback=False),
                               "Hola. Ahora haré una pausa. Yaku está lista.", args)
                else:
                    for state in (args.state,) if args.state else selected:
                        if state in STATES or args.advanced_hmi:
                            set_state(link, state)
                            time.sleep(args.hold)
                        else:
                            print(f"{state}: disponible en la galería.")
            finally:
                set_state(link, "IDLE")
    except (OSError, ValueError, ProtocolError) as exc:
        print(f"Error de demostración: {exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130
    return 0


if __name__ == "__main__":
    sys.exit(main())
