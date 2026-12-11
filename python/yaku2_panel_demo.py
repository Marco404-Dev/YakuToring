"""Exercise the versioned Yaku 2.0 visual IDs on the physical panel."""

import argparse
import json
from pathlib import Path
import time

from gota_link import enable_advanced_panel, open_link, set_state, show_visual


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default="COM8")
    parser.add_argument("--list", action="store_true")
    parser.add_argument("--id", type=int, action="append")
    parser.add_argument("--hold", type=float, default=3)
    args = parser.parse_args()
    manifest = Path(__file__).resolve().parents[1] / "nextion/yaku2_manifest.json"
    entries = json.loads(manifest.read_text(encoding="utf-8"))["states"]
    if args.list:
        for entry in entries:
            print(f'{entry["id"]:2}  {entry["name"]}')
        return
    if not args.id or not .5 <= args.hold <= 30:
        parser.error("Indica al menos un --id y una espera de 0,5 a 30 segundos.")
    with open_link(args.port) as link:
        enable_advanced_panel(link, face2=True)
        try:
            for visual_id in args.id:
                show_visual(link, visual_id)
                time.sleep(args.hold)
        finally:
            set_state(link, "IDLE")


if __name__ == "__main__":
    main()
