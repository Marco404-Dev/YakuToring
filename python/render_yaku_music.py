"""Preview a Christmas dance on Yaku's existing canvas for a future TFT."""

from math import pi, sin
from pathlib import Path

from PIL import ImageDraw

from render_proposals import render


def main():
    output = Path(__file__).resolve().parents[1] / "assets/animations/yaku-navidad.gif"
    frames = []
    for step in range(16):
        phase = 2 * pi * step / 16
        image = render("gota", gaze=5*sin(phase), eye_open=.12 if step in (6, 7) else .82,
                       mouth=3, wave=phase, status="Música")
        draw = ImageDraw.Draw(image)
        tilt = 8 * sin(phase)
        draw.polygon([(211, 74), (266, 71), (236+tilt, 33), (220+tilt, 51)],
                     fill="#963b50", outline="#c87179")
        draw.rounded_rectangle((207, 67, 271, 80), radius=6, fill="#bbdfdc")
        draw.ellipse((230+tilt, 26, 242+tilt, 38), fill="#e0f1e9")
        for index in range(9):
            x = 78 + (index * 37) % 340
            y = 48 + (index * 17 + 2 * step) % 141
            if 145 < x < 331 and y < 204:
                continue
            draw.line((x-2, y, x+2, y), fill="#6b9da7")
            draw.line((x, y-2, x, y+2), fill="#6b9da7")
        for index, x in enumerate((110, 355, 398)):
            y = 132 + 9*sin(phase + index)
            draw.ellipse((x-5, y-3, x+4, y+3), fill="#62b7aa")
            draw.line((x+3, y, x+3, y-14, x+9, y-10), fill="#62b7aa", width=2)
        frames.append(image)
    frames[0].save(output, save_all=True, append_images=frames[1:], duration=95, loop=0)


if __name__ == "__main__":
    main()
