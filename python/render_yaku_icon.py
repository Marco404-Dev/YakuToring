"""Create the Windows icon from Yaku's original selected face."""

from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
with Image.open(ROOT / "assets/proposals/gota.png") as portrait:
    face = portrait.crop((140, 40, 340, 240)).resize((232, 232), Image.Resampling.LANCZOS)
canvas = Image.new("RGBA", (256, 256))
mask = Image.new("L", (256, 256))
ImageDraw.Draw(mask).rounded_rectangle((2, 2, 253, 253), 54, fill=255)
background = Image.new("RGBA", canvas.size, "#071620")
background.paste(face, (12, 12))
canvas.paste(background, (0, 0), mask)
canvas.save(ROOT / "assets/Yaku.ico", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
