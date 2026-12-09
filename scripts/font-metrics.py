"""
Rebuild src/assets/fonts/metrics.json from the poster fonts themselves.

The posters measure text with these widths, and drop any character that has
none (it can't be drawn). The widths used to be written for plain ASCII only,
so a name like MOTHRĀ lost its Ā even though every poster font draws it. Now
every character each font really has gets a width.

Run after changing any font in src/assets/fonts:
    pip install fonttools && python3 scripts/font-metrics.py
"""
import json
from pathlib import Path

from fontTools.ttLib import TTFont

FONTS = Path(__file__).resolve().parent.parent / "src" / "assets" / "fonts"
FACES = {
    "display": "ODDisplay-800.ttf",
    "displayMid": "ODDisplay-600.ttf",
    "mono": "ODMono-700.ttf",
    "neon": "ODNeon-400.ttf",
    "script": "ODScript-400.ttf",
}


def metrics(path: Path) -> dict:
    f = TTFont(path)
    cmap, hmtx, upm = f.getBestCmap(), f["hmtx"], f["head"].unitsPerEm
    widths = {}
    for cp, glyph in sorted(cmap.items()):
        if cp < 32 or 0x7F <= cp < 0xA0 or 0xD800 <= cp <= 0xDFFF:
            continue  # control characters and surrogates
        widths[chr(cp)] = round(hmtx[glyph][0] / upm, 4)
    letters = [widths[c] for c in "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz" if c in widths]
    os2, hhea = f["OS/2"], f["hhea"]
    return {
        "widths": widths,
        "default": round(sum(letters) / len(letters), 4),
        "capHeight": round(getattr(os2, "sCapHeight", 0.7 * upm) / upm, 4),
        "ascent": round(hhea.ascent / upm, 4),
        "descent": round(hhea.descent / upm, 4),
    }


out = {face: metrics(FONTS / file) for face, file in FACES.items()}
(FONTS / "metrics.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
for face, m in out.items():
    print(face, len(m["widths"]), "characters, default", m["default"])
