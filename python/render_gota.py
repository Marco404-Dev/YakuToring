"""Generate Gota's Nextion resources, timer event and animated preview."""

import json
from math import pi, sin
from pathlib import Path

from render_proposals import render

ROOT = Path(__file__).resolve().parents[1]
FRAMES = ROOT / "assets" / "animations" / "gota"
NEXTION = ROOT / "nextion"
TICK_MS = 80


def idle():
    return [
        (10, {}),
        (2, {"gaze": 1, "level": .94, "wave": .16}),
        (4, {"gaze": 2, "level": .88, "wave": .32}),
        (2, {"gaze": 1, "level": .94, "wave": .16}),
        (12, {}),
        (1, {"eye_open": .45}),
        (1, {"eye_open": .07}),
        (1, {"eye_open": .45}),
        (14, {}),
    ]


def cycle(count, ticks, pose):
    return [(ticks, pose(2*pi*i/count, i)) for i in range(count)]


STATES = [
    ("STARTUP", "Iniciando", "#72f7e6", [
        (1, {"eye_open": .06, "level": .18}),
        (1, {"eye_open": .20, "level": .35, "wave": .2}),
        (1, {"eye_open": .46, "level": .60, "wave": .5}),
        (1, {"eye_open": .77, "level": .84, "wave": .8}),
        (5, {"eye_open": 1, "wave": 1.1}),
    ]),
    ("IDLE", "En reposo", "#76fff0", idle()),
    ("LISTENING", "Escuchando", "#68ffe6", cycle(8, 2, lambda phase, i: {
        "eye_open": 1 + .10*sin(phase), "wave": phase,
    })),
    ("THINKING", "Procesando", "#79dffb", cycle(8, 2, lambda phase, i: {
        "gaze": 5*sin(phase), "eye_open": .82 + .1*sin(phase),
        "wave": phase, "expression": "suenio",
    })),
    ("SPEAKING", "Hablando", "#72faee", [
        (ticks, {"mouth": mouth, "gaze": gaze})
        for ticks, mouth, gaze in [(1, 2, 0), (1, 6, 0), (2, 13, 1), (1, 6, 1),
                                  (1, 0, 1), (1, 4, 0), (2, 9, -1), (2, 2, 0)]
    ]),
    ("HAPPY", "Con gusto", "#8cffe0", [
        (2, {"eye_open": .70, "mouth": 3}),
        (2, {"eye_open": .45, "mouth": 7, "wave": .30}),
        (9, {"eye_open": .62, "mouth": 4, "wave": .60}),
        (2, {"eye_open": .83, "mouth": 2, "wave": .25}),
    ]),
    ("ALERT", "Alerta ambiental", "#ffd182", cycle(6, 3, lambda phase, i: {
        "eye_open": 1.08, "mouth": 8, "expression": "alerta",
        "level": .84 + .16*sin(phase), "wave": phase,
    })),
    ("ERROR", "Error de enlace", "#ff9b99", [
        (6, {"eye_open": .66, "expression": "error", "gaze": -3}),
        (6, {"eye_open": .66, "expression": "error", "gaze": 3, "level": .68}),
    ]),
    ("SLEEP", "En descanso", "#529cae", cycle(6, 5, lambda phase, i: {
        "eye_open": .09, "level": .55 + .22*sin(phase), "wave": phase,
        "expression": "suenio",
    })),
]


def write_timer(states):
    # sys0 is requested state, sys1 is active state, sys2 is elapsed ticks.
    lines = [
        "if(sys0<0||sys0>8)", "{", "  sys0=7", "}",
        "if(sys0!=sys1)", "{", "  sys1=sys0", "  sys2=0", "}",
    ]
    for state in states:
        elapsed = 0
        lines += [f'if(sys1=={state["id"]})', "{"]
        for frame in state["frames"]:
            lines += [
                f"  if(sys2=={elapsed})", "  {",
                f'    p0.pic={frame["picture_id"]}', "  }",
            ]
            elapsed += frame["ticks"]
        lines += [f"  if(sys2>={elapsed - 1})", "  {"]
        if state["name"] in ("STARTUP", "HAPPY"):
            lines += ["    sys0=1"]
        lines += ["    sys2=-1", "  }", "}"]
    lines += ["sys2=sys2+1"]
    (NEXTION / "timer_event.txt").write_text("\n".join(lines) + "\n", encoding="ascii")


def generate():
    FRAMES.mkdir(parents=True, exist_ok=True)
    NEXTION.mkdir(parents=True, exist_ok=True)
    assets = {}
    states = []
    preview = []
    durations = []
    for state_id, (name, status, accent, poses) in enumerate(STATES):
        frame_list = []
        for ticks, pose in poses:
            frame = render("gota", status=status, accent=accent, **pose)
            pixels = frame.tobytes()
            if pixels not in assets:
                picture_id = len(assets)
                filename = f"{picture_id:03d}_{name.lower()}.png"
                frame.save(FRAMES / filename, optimize=True)
                assets[pixels] = (picture_id, filename)
            picture_id, filename = assets[pixels]
            frame_list.append({"picture_id": picture_id, "file": filename, "ticks": ticks})
            preview.append(frame)
            durations.append(ticks*TICK_MS)
        states.append({"id": state_id, "name": name, "frames": frame_list})
    preview[0].save(
        ROOT / "assets" / "animations" / "gota_preview.gif",
        save_all=True, append_images=preview[1:], duration=durations,
        loop=0, optimize=True,
    )
    manifest = {"tick_ms": TICK_MS, "picture_count": len(assets), "states": states}
    (NEXTION / "pictures.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="ascii")
    (NEXTION / "page_init.txt").write_text("sys0=0\nsys1=0\nsys2=0\n", encoding="ascii")
    (NEXTION / "import_selection.txt").write_text(
        " ".join(f'"{filename}"' for _, filename in assets.values()) + "\n", encoding="ascii",
    )
    write_timer(states)


if __name__ == "__main__":
    generate()
