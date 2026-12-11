"""Animation IDs and touch zones shared by the host and HMI build."""

from pathlib import Path
import json

ANIMATIONS = {"PELOTA": 9, "BURBUJAS": 10, "PLANTA": 11, "SUENO": 12}
ROOT = Path(__file__).resolve().parents[1]


def touch_action(point, state):
    if point is None:
        return "wake" if state in ("SLEEP", "SUENO") else None
    x, y = point
    if (420 <= x < 480 and y < 55) or state in ("SLEEP", "SUENO"):
        return "wake"
    if 330 <= x <= 437 and 60 <= y <= 200:
        return {"BURBUJAS": "IDLE", "PELOTA": "HAPPY", "PLANTA": "HAPPY"}.get(state)
    if 173 <= x <= 308 and 55 <= y <= 120:
        return "HAPPY"
    if (164 <= x <= 195 or 285 <= x <= 316) and 130 <= y <= 164:
        return "THINKING"
    return None


def build_timer():
    source = (ROOT / "nextion/timer_event.txt").read_text(encoding="ascii")
    manifest = json.loads((ROOT / ".yaku/nextion-autonomia/manifest.json").read_text(encoding="utf-8"))
    source = source.replace("sys0>8", f"sys0>{max(ANIMATIONS.values())}")
    marker = "sys2=sys2+1"
    assert source.count(marker) == 1
    blocks = []
    for entry in manifest:
        frames = entry["frames"]
        name = entry["name"].upper()
        blocks += [f"if(sys1=={ANIMATIONS[name]})", "{"]
        frame_ticks = max(1, entry["duration_ms_per_frame"] / 80)
        for index, frame in enumerate(frames):
            blocks += [f"  if(sys2=={round(index * frame_ticks)})", "  {",
                       f"    p0.pic={frame['picture_id']}", "  }"]
        blocks += [f"  if(sys2>={max(round(len(frames)*frame_ticks)-1, round((len(frames)-1)*frame_ticks))})",
                   "  {", "    sys2=-1", "  }", "}"]
    # The button is drawn above p0 after its frame update, without another image.
    blocks += ["cir 448,27,16,15724", "draw 445,18,451,28,52828",
               "line 441,26,441,30,52828", "line 455,26,455,30,52828",
               "line 441,31,455,31,52828", "line 448,31,448,36,52828",
               "line 444,36,452,36,52828", "if(sys1==2)", "{",
               "  fill 446,19,5,9,52828", "}", marker]
    return source.replace(marker, "\n".join(blocks))


if __name__ == "__main__":
    (ROOT / "nextion/advanced_timer_event.txt").write_text(build_timer(), encoding="ascii")
