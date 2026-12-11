"""Build the local gallery of installed poses and candidate animations."""

import argparse
import html
import json
from math import pi, sin
from pathlib import Path

from PIL import Image, ImageDraw

from render_proposals import render

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets/animations/autonomia"
MANIFEST = ROOT / "nextion/pictures.json"
PROTOTYPES = {
    "pelota": ("Pelota", 70, 16),
    "burbujas": ("Burbujas", 110, 18),
    "planta": ("Cuidar la planta", 145, 14),
    "sueno": ("Sueño de burbujas", 210, 16),
}


def paint(key, step, count):
    phase = 2 * pi * step / count
    bedtime = key == "sueno"
    image = render("gota", eye_open=.09 if bedtime else .91 + .07 * sin(phase),
                   gaze=0 if bedtime else 6 * sin(phase), wave=phase,
                   level=.56 + .17 * sin(phase) if bedtime else .96,
                   status=PROTOTYPES[key][0], expression="suenio" if bedtime else "neutral")
    draw = ImageDraw.Draw(image)
    if key == "pelota":
        x = 354 + 52 * step / (count - 1)
        y = 173 - 67 * abs(sin(phase))
        draw.ellipse((x-11,y-11,x+11,y+11), fill="#123943", outline="#5dc5bc", width=2)
        draw.arc((x-7,y-7,x+7,y+7), 195, 278, fill="#a0eadc", width=1)
    if key in {"burbujas", "sueno"}:
        for index in range(3):
            age = ((step + index * 5) % count) / count
            x = 345 + 30 * index + 7 * sin(phase + index)
            y = 172 - age * 104
            r = 3 + index * 2
            if age < .84:
                draw.ellipse((x-r,y-r,x+r,y+r), outline="#62bab6")
                draw.point((round(x-1), round(y-r+2)), fill="#9de7d6")
            elif not bedtime:
                for dx, dy in ((-1, 0), (0, -1), (1, 0), (0, 1)):
                    draw.point((round(x+dx*(r+3)), round(y+dy*(r+3))), fill="#79cdbd")
        if bedtime and step > count // 3:
            x, y = 309, 104 - step
            draw.line((x,y,x+8,y,x,y+8,x+8,y+8), fill="#65adb6", width=1)
    if key == "planta":
        draw.polygon(((366,171),(396,171),(390,193),(373,193)),
                     fill="#244d57", outline="#508b89")
        lean = 4 * sin(phase)
        draw.line((381,171,381+lean,137), fill="#78baa5", width=2)
        draw.ellipse((366+lean,143,382+lean,150), fill="#488f78")
        draw.ellipse((381+lean,145,397+lean,152), fill="#6cb19a")
        for index in range(3):
            y = 111 + ((step * 5 + index * 9) % 30)
            x = 386 + index * 7
            draw.ellipse((x,y,x+2,y+4), fill="#6cc4cd")
    return image


def gif(path, frames, durations):
    frames[0].save(path, save_all=True, append_images=frames[1:],
                   duration=durations, loop=0, optimize=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage-nextion", action="store_true",
                        help="Exporta PNG y un manifiesto para una futura copia del HMI")
    options = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    rows = []
    for entry in json.loads(MANIFEST.read_text(encoding="utf-8"))["states"]:
        name = entry["name"].lower()
        frames = [Image.open(OUT.parent / "gota" / frame["file"]).convert("RGB")
                  for frame in entry["frames"]]
        gif(OUT / f"{name}.gif", frames, [frame["ticks"] * 80 for frame in entry["frames"]])
        rows.append((entry["name"], name, "TFT original"))
    staged = ROOT / ".yaku" / "nextion-autonomia"
    entries = []
    picture_id = 51
    for key, (title, speed, count) in PROTOTYPES.items():
        frames = [paint(key, step, count) for step in range(count)]
        gif(OUT / f"{key}.gif", frames, speed)
        rows.append((title, key, "Prototipo para revisión"))
        if options.stage_nextion:
            staged.mkdir(parents=True, exist_ok=True)
            files = []
            for frame in frames:
                name = f"{picture_id:03d}_{key}.png"
                frame.save(staged / name, optimize=True)
                files.append({"picture_id": picture_id, "file": name})
                picture_id += 1
            entries.append({"name": key, "duration_ms_per_frame": speed, "frames": files})
    if options.stage_nextion:
        (staged / "manifest.json").write_text(json.dumps(entries, indent=2), encoding="utf-8")
    cards = "".join(f'<figure><img src="{key}.gif" alt="{html.escape(title)}" width="480" height="272">'
                    f'<figcaption>{html.escape(title)} · {group}</figcaption></figure>'
                    for title, key, group in rows)
    (OUT / "index.html").write_text(
        '<!doctype html><html lang="es"><meta charset="utf-8"><title>Animaciones de Yaku</title>'
        '<style>body{background:#071624;color:#d4ebe7;font:16px system-ui;margin:2rem}'
        'main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:1rem}'
        'figure{margin:0;background:#112738;padding:.75rem}img{width:100%;height:auto}</style>'
        f'<h1>Animaciones de Yaku</h1><main>{cards}</main></html>', encoding="utf-8")


if __name__ == "__main__":
    main()
