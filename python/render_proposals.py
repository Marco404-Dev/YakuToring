"""Render the three 480 × 272 YakuToring design studies with Pillow."""

from math import exp, sin
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

SIZE = (480, 272)
SCALE = 3
OUTPUT = Path(__file__).resolve().parents[1] / "assets" / "proposals"


def render(style, *, eye_open=1, gaze=0, mouth=0, wave=0, level=1,
           status="En reposo", accent="#55dcd1", expression="neutral"):
    width, height = SIZE
    image = Image.new("RGB", SIZE)
    image.putdata([
        (4 + int(4 * g), 13 + int(24 * g), 22 + int(30 * g))
        for y in range(height) for x in range(width)
        for g in [exp(-((x - 240) / 172) ** 2 - ((y - 132) / 100) ** 2)]
    ])
    image = image.resize((width * SCALE, height * SCALE), Image.Resampling.BICUBIC)
    draw = ImageDraw.Draw(image)

    def box(bounds):
        return tuple(round(v * SCALE) for v in bounds)

    def line(points, color, weight=1):
        draw.line([box(p) for p in points], fill=color, width=round(weight * SCALE), joint="curve")

    def ellipse(bounds, color, outline=None, weight=1):
        draw.ellipse(box(bounds), fill=color, outline=outline, width=round(weight * SCALE))

    def arc(bounds, start, end, color, weight=1):
        draw.arc(box(bounds), start, end, fill=color, width=round(weight * SCALE))

    def pill(bounds, radius, color, outline=None):
        draw.rounded_rectangle(box(bounds), radius=radius * SCALE, fill=color, outline=outline, width=SCALE)

    def label(position, value, size, color, anchor="lt"):
        font = ImageFont.load_default(size=size * SCALE)
        draw.text(box(position), value, fill=color, font=font, anchor=anchor)

    for x in range(23, 460, 16):
        for y in range(51, 227, 16):
            ellipse((x, y, x + .6, y + .6), "#1b3944")

    if style == "marea":
        pill((105, 65, 375, 208), 65, "#092532", "#296478")
        pill((113, 74, 367, 200), 58, "#071923", "#173d4d")
        for radius in (19, 24, 29):
            for x in (105, 375):
                arc((x-radius, 137-radius, x+radius, 137+radius),
                    120 if x < 240 else -60, 240 if x < 240 else 60, "#265565")

    elif style == "gota":
        outline = [(240, 48), (216, 69), (183, 93), (164, 119), (160, 148),
                   (172, 176), (198, 195), (240, 202), (282, 195), (308, 176),
                   (320, 148), (316, 119), (297, 93), (264, 69), (240, 48)]
        # Chaikin corner cutting rounds the shell while preserving the droplet silhouette.
        for _ in range(4):
            outline = [p for (x, y), (u, v) in zip(outline, outline[1:])
                       for p in ((.75*x+.25*u, .75*y+.25*v), (.25*x+.75*u, .25*y+.75*v))]
            outline.append(outline[0])
        draw.polygon([box(p) for p in outline], fill="#103541")
        line(outline, "#398487", 1.5)
        for offset in (0, 9, 18):
            line([(x, 204 + offset + 4*sin((x-240)/22 + wave)) for x in range(116+offset, 365-offset)], "#24535e")
    else:
        for radius in (80, 94, 109):
            for start in (12, 116, 192, 296):
                arc((240-radius, 132-radius, 240+radius, 132+radius), start, start+51, "#1e495a")
        for x in (92, 388):
            line([(x-14, 132), (x+14, 132)], "#285569")
            line([(x, 119), (x, 145)], "#285569")

    base = image
    marks = Image.new("RGB", image.size)
    draw = ImageDraw.Draw(marks)
    if style == "marea":
        for x in (186, 294):
            pill((x-22, 107, x+22, 150), 18, "#3debdc")
            pill((x-17, 111, x+17, 138), 13, "#91fff0")
        arc((218, 151, 262, 173), 20, 160, "#58dece", 3)
    elif style == "gota":
        for x in (203, 277):
            center = 132.5
            def eye_y(y):
                return center + (y-center)*eye_open

            ellipse((x-14, eye_y(116), x+14, eye_y(149)), accent)
            if eye_open > .22:
                ellipse((x-8+gaze, eye_y(121), x+8+gaze, eye_y(145)), "#0b3545")
                ellipse((x-5+gaze, eye_y(122), x+1+gaze, eye_y(128)), "#d9fffa")
            if expression in ("alerta", "error"):
                rise = 4 if expression == "alerta" else -4
                side = 1 if x < 240 else -1
                line([(x-11, 108-rise*side), (x+11, 108+rise*side)], accent, 2)
        for x in (184, 296):
            pill((x-7, 152, x+7, 155), 1, "#56b9b5")
        if mouth > 1:
            ellipse((228-mouth/2, 157-mouth/2, 252+mouth/2, 158+mouth/2), "#0a303d", accent, 2)
        elif expression == "error":
            arc((230, 155, 250, 170), 195, 345, accent, 2)
        elif expression == "suenio":
            ellipse((236, 157, 244, 162), accent)
        else:
            arc((228, 145, 252, 165), 14, 166, accent, 3)
    else:
        for x in (196, 284):
            arc((x-26, 102, x+26, 154), 15, 345, "#4ee8f5", 3)
            arc((x-19, 109, x+19, 147), 72, 263, "#358a9f", 1)
            ellipse((x-7, 122, x+7, 136), "#a9fbff")
        line([(213, 167), (226, 167), (232, 162), (248, 162), (254, 167), (267, 167)], "#77e7f0", 2)

    if level != 1:
        marks = marks.point([round(i * level) for i in range(256)] * 3)
    image = ImageChops.screen(ImageChops.screen(base, marks.filter(ImageFilter.GaussianBlur(6 * SCALE))), marks)
    draw = ImageDraw.Draw(image)
    line([(23, 22), (28, 17), (33, 22), (28, 28), (23, 22)], "#69e8dd", 1.5)
    label((41, 17), "YakuToring", 14, "#b8dce0")
    font = ImageFont.load_default(size=11 * SCALE)
    dot_x = 457 - font.getlength(status) / SCALE - 10
    ellipse((dot_x, 238, dot_x+5, 243), accent)
    label((457, 235), status, 11, "#9bc2ca", "rt")
    return image.resize(SIZE, Image.Resampling.LANCZOS)


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name in ("marea", "gota", "sonar"):
        render(name).save(OUTPUT / f"{name}.png", optimize=True)
