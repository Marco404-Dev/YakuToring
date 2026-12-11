from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "nextion"
STATES = (
    ("Desconectada", 50731), ("En reposo", 38422), ("Escuchando", 63536),
    ("Procesando", 64834), ("Hablando", 20203), ("Jugando", 63516),
    ("Música", 47295), ("Durmiendo", 33972),
)


def build():
    original = (ROOT / "yaku2_timer_event.txt").read_text(encoding="ascii")
    face = original.split("cir 448,27", 1)[0].rstrip()
    body = ["if(hudpic==-1)", "{", "  vis t0,0", "  ref p0", "}",
            "if(hudmouth==0)", "{", *("  " + line for line in face.splitlines()),
            "  sys2=sys2+1", "}", "hudclock=hudclock+1",
            "if(hudclock>=12)", "{", "  hudclock=0", "}",
            "hudstate=hudmode", "if(hudttl>0)", "{", "  hudttl=hudttl-1", "}else",
            "{", "  hudstate=0", "  hudmouth=0", "}",
            "if(p0.pic!=hudpic||hudstate!=hudshown)", "{",
            "  doevents",
            "  picq 42,11,160,32,p0.pic",
            "  cirs 49,26,4,21162",
            "  cirs 448,27,17,6339", "  cir 448,27,17,25467",
            "  draw 445,17,451,28,57087",
            "  line 441,25,441,29,57087", "  line 455,25,455,29,57087",
            "  line 442,30,454,30,57087", "  line 448,30,448,36,57087",
            "  line 444,36,452,36,57087"]
    for index, (label, color) in enumerate(STATES):
        body += [f"  if(hudstate=={index})", "  {", f"    cirs 49,25,3,{color}",
                 f'    xstr 59,16,111,18,0,57087,0,0,1,3,"{label}"', "  }"]
    body += ["  picq 60,236,360,36,p0.pic",
             "  hudwave=-1", "  hudtitle=1", "  hudshown=hudstate",
             "  hudpic=p0.pic", "}",
             "if(hudstate==3)", "{", "  picq 147,20,28,12,p0.pic",
             "  cirs 152,25,2,64834",
             "  if(hudclock>=4)", "  {", "    cirs 161,25,2,64834", "  }",
             "  if(hudclock>=8)", "  {", "    cirs 170,25,2,64834", "  }", "}",
             "if(hudstate==2&&hudwave!=hudlevel)", "{", "  hudwave=hudlevel",
             "  hudtop=255-hudwave", "  hudbottom=255+hudwave",
             "  picq 197,236,86,36,p0.pic",
             "  line 201,255,218,255,30174", "  line 218,255,229,hudtop,30174",
             "  line 229,hudtop,250,hudbottom,30174", "  line 250,hudbottom,262,255,30174",
             "  line 262,255,278,255,30174", "}",
             "if(hudstate==6&&hudtitle==1)", "{", "  hudtitle=0",
             "  picq 60,238,360,25,p0.pic",
             "  xstr 62,243,356,18,0,52828,0,1,1,3,t0.txt", "}"]
    return "\n".join(body) + "\n"


if __name__ == "__main__":
    (ROOT / "yaku2_estado_timer.txt").write_text(build(), encoding="utf-8")
