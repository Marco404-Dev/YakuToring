import json
import re
import unittest
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]


class GotaAssetsTest(unittest.TestCase):
    def test_import_order_and_png_resources(self):
        manifest = json.loads((ROOT / "nextion" / "pictures.json").read_text())
        png_dir = ROOT / "assets" / "animations" / "gota"
        pictures = sorted(png_dir.glob("*.png"))
        self.assertEqual(len(pictures), manifest["picture_count"])
        selection = (ROOT / "nextion" / "import_selection.txt").read_text()
        self.assertEqual(re.findall(r'"([^"]+)"', selection), [p.name for p in pictures])
        for picture in pictures:
            with Image.open(picture) as image:
                self.assertEqual((image.format, image.mode, image.size), ("PNG", "RGB", (480, 272)))
                image.verify()

    def test_timer_matches_the_preview_timeline(self):
        manifest = json.loads((ROOT / "nextion" / "pictures.json").read_text())
        timer = (ROOT / "nextion" / "timer_event.txt").read_text()
        states = manifest["states"]
        self.assertEqual([s["id"] for s in states], list(range(9)))
        self.assertEqual([s["name"] for s in states],
                         "STARTUP IDLE LISTENING THINKING SPEAKING HAPPY ALERT ERROR SLEEP".split())
        self.assertEqual(timer.count("sys0=1"), 2)
        self.assertEqual(timer.count("{"), timer.count("}"))
        blocks = re.split(r"if\(sys1==\d\)", timer)[1:]
        self.assertEqual(len(blocks), len(states))
        total_ticks = 0
        for state, block in zip(states, blocks):
            timeline = []
            ticks = 0
            for frame in state["frames"]:
                picture = frame["picture_id"]
                self.assertTrue(0 <= picture < manifest["picture_count"])
                self.assertTrue(frame["file"].startswith(f"{picture:03d}_"))
                self.assertGreater(frame["ticks"], 0)
                timeline.append((ticks, picture))
                ticks += frame["ticks"]
            commands = re.findall(r"sys2==(\d+)\).*?p0\.pic=(\d+)", block, re.S)
            self.assertEqual([(int(t), int(p)) for t, p in commands], timeline)
            self.assertIn(f"if(sys2>={ticks - 1})", block)
            total_ticks += ticks
        with Image.open(ROOT / "assets" / "animations" / "gota_preview.gif") as preview:
            duration = 0
            for i in range(preview.n_frames):
                preview.seek(i)
                duration += preview.info["duration"]
        self.assertEqual(duration, total_ticks * manifest["tick_ms"])
