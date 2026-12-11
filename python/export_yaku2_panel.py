"""Export the approved gallery to numbered Nextion pictures and timer source."""

import base64
import hashlib
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / ".yaku/yaku2-pictures"
MANIFEST = ROOT / "nextion/yaku2_manifest.json"
FRAMES = """({expression, animation, time, style, level, color}) => {
  $("expression").value=expression; $("animation").value=animation;
  $("eyeColor").value=color; current={}; last=-10000; epoch=0; nextBlink=Infinity;
  blinkAt=-10000; speakingSince=null;
  render(time);
  if(style==="B")drawSpeechMouth(ctx,240,185,speechShapes[["closed","ajar","flat","round","oval"][level]],color);
  if(style==="C")for(let i=-3;i<=3;i++){
    const h=2+level*(5-Math.abs(i));
    rounded(239+i*7,185-h/2,3,h,1,color);
  }
  return $("face").toDataURL("image/png").split(",")[1];
}"""
COMPATIBLE = [
    ("STARTUP", "Atenta", "wake"), ("IDLE", "Neutral", "blink"),
    ("LISTENING", "Atenta", "still"), ("THINKING", "Concentrada", "independent"),
    ("SPEAKING", "Neutral", "still"), ("HAPPY", "Feliz", "blink"),
    ("ALERT", "Preocupada", "still"), ("ERROR", "Confundida", "still"),
    ("SLEEP", "Dormida", "still"), ("PELOTA", "Neutral", "ball"),
    ("BURBUJAS", "Curiosa", "bubble"), ("PLANTA", "Feliz", "plant"),
    ("SUENO", "Dormida", "dream"), ("MUSICA", "Feliz", "dance"),
]


def main():
    BUILD.mkdir(parents=True, exist_ok=True)
    manifest = {"states": [], "lips": {}, "themes": {}, "first_picture": 51}
    seen = {}
    with sync_playwright() as engine:
        browser = engine.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page()
        page.add_init_script("window.requestAnimationFrame=()=>0")
        page.goto((ROOT / "assets/yaku-2/index.html").as_uri())
        expressions, animations, themes = page.evaluate(
            "() => [Object.keys(poses),Object.entries(motions),Object.entries(themes)]")

        def picture(expression, animation, time=0, style="", level=0, color="#72d7ff"):
            raw = base64.b64decode(page.evaluate(FRAMES, dict(expression=expression,
                animation=animation, time=time, style=style, level=level, color=color)))
            digest = hashlib.sha256(raw).digest()
            if digest not in seen:
                index = manifest["first_picture"] + len(seen)
                (BUILD / f"{index:03d}.png").write_bytes(raw)
                seen[digest] = index
            return seen[digest]

        def state(name, expression, animation):
            times = [0] if animation == "still" else (
                [0, 60, 110, 160, 210, 450] if animation in {"blink", "double"} else
                [index*160 for index in range(12)])
            frames = [picture(expression, animation, time) for time in times]
            manifest["states"].append({"name": name, "id": len(manifest["states"]), "frames": frames})

        for entry in COMPATIBLE:
            state(*entry)
        for name in expressions:
            state(name, name, "still")
        for name, animation in animations:
            if animation != "still":
                state(name, "Neutral", animation)
        for name, color in themes:
            if name != "Gota original":
                manifest["themes"][name] = picture("Neutral", "still", color=color)
        for style in "ABC":
            manifest["lips"][style] = [picture("Neutral", "still", style=style, level=i)
                                       for i in range(5)]
        browser.close()
    manifest["new_picture_count"] = len(seen)
    write_manifest(manifest)
    print(f"{len(seen)} PNG, {len(manifest['states'])} estados")


def write_manifest(manifest):
    start = next((state["id"] for state in manifest["states"] if state.get("group") == "theme"),
                 len(manifest["states"]))
    manifest["states"] = manifest["states"][:start]
    for name, picture_id in (manifest["themes"] | {"Gota original": 5}).items():
        manifest["states"].append({"name": name, "id": len(manifest["states"]),
                                   "frames": [picture_id], "group": "theme"})
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
    lines = [f"if(sys0<0||sys0>{len(manifest['states'])-1})", "{", "  sys0=7", "}",
             "if(sys0!=sys1)", "{", "  sys1=sys0", "  sys2=0", "}"]
    for state in manifest["states"]:
        lines += [f"if(sys1=={state['id']})", "{"]
        frames = state["frames"]
        if len(frames) == 1:
            lines += [f"  if(p0.pic!={frames[0]})", "  {", f"    p0.pic={frames[0]}", "  }"]
        else:
            index = 0
            while index < len(frames):
                end = index + 1
                while end < len(frames) and frames[end] == frames[index] + end - index:
                    end += 1
                if end - index >= 3:
                    lines += [f"  if(sys2>={index}&&sys2<{end})", "  {",
                              f"    p0.pic=sys2+{frames[index]-index}", "  }"]
                else:
                    for tick in range(index, end):
                        lines += [f"  if(sys2=={tick})", "  {", f"    p0.pic={frames[tick]}", "  }"]
                index = end
        lines += [f"  if(sys2>={len(state['frames'])-1})", "  {", "    sys2=-1", "  }", "}"]
    lines += ["cir 448,27,16,15724", "draw 445,18,451,28,52828",
              "line 441,26,441,30,52828", "line 455,26,455,30,52828",
              "line 441,31,455,31,52828", "line 448,31,448,36,52828",
              "line 444,36,452,36,52828", "sys2=sys2+1"]
    (ROOT / "nextion/yaku2_timer_event.txt").write_text("\n".join(lines)+"\n", encoding="ascii")


if __name__ == "__main__":
    main()
