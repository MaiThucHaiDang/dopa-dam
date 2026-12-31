"""Draws the DopaDam icon (a dam holding back water) and exports every size the apps use. The Android
launcher has the same drawing as a vector (ic_launcher_foreground.xml).

Usage: python shared/brand/make_icons.py
Needs Pillow. Colors come from shared/design-tokens/tokens.json.
"""
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
TOKENS = json.loads((ROOT / "shared/design-tokens/tokens.json").read_text(encoding="utf-8"))["color"]
S = 4096  # draw large, then downsample for anti-aliasing


def hex_rgb(value):
    return tuple(int(value[i : i + 2], 16) for i in (1, 3, 5))


def p(x, y):
    return (round(x * S), round(y * S))


def bezier(a, b, c, d, steps=60):
    out = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        out.append(tuple(u**3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t**3 * d[k] for k in (0, 1)))
    return out


def draw_square():
    """The full-bleed picture: water to the brim of a dam that runs out of the frame."""
    img = Image.new("RGB", (S, S), hex_rgb(TOKENS["bg"]))
    d = ImageDraw.Draw(img)
    water = [p(x / 200, 0.47 + 0.022 * math.sin(x / 200 * math.pi * 6)) for x in range(0, 111)]
    d.polygon([*water, p(0.55, 1), p(0, 1)], fill=hex_rgb(TOKENS["accent"]))
    face = bezier((0.60, 0.25), (0.615, 0.52), (0.70, 0.78), (0.90, 1.0))
    d.polygon([p(0.47, 0.25), *(p(*q) for q in face), p(0.47, 1)], fill=hex_rgb(TOKENS["text"]))
    # The road over the crest.
    d.rectangle([p(0.43, 0.20), p(0.64, 0.255)], fill=hex_rgb(TOKENS["text"]))
    return img


def draw_master():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([p(0.04, 0.04), p(0.96, 0.96)], radius=round(0.2 * S), fill=255)
    inner = draw_square().resize((round(0.92 * S), round(0.92 * S)), Image.LANCZOS)
    square = Image.new("RGB", (S, S))
    square.paste(inner, p(0.04, 0.04))
    img.paste(square, (0, 0), mask)
    return img


def main():
    master, square = draw_master(), draw_square()
    outputs = {
        "shared/brand/icon-1024.png": 1024,
        "extension/icons/icon-16.png": 16,
        "extension/icons/icon-32.png": 32,
        "extension/icons/icon-48.png": 48,
        "extension/icons/icon-128.png": 128,
        "agent/ui/public/icon.png": 128,
        "agent/src-tauri/icons/32x32.png": 32,
        "agent/src-tauri/icons/128x128.png": 128,
        "agent/src-tauri/icons/128x128@2x.png": 256,
        "agent/src-tauri/icons/icon.png": 512,
    }
    # Phones cut the corners themselves.
    squares = {
        "ios/icons/icon-32.png": 32,
        "ios/icons/icon-192.png": 192,
        "ios/icons/icon-512.png": 512,
        "ios/icons/apple-touch-icon.png": 180,
        "ios/native/DopaDam/Assets.xcassets/AppIcon.appiconset/icon-1024.png": 1024,
    }
    for source, files in ((master, outputs), (square, squares)):
        for name, size in files.items():
            source.resize((size, size), Image.LANCZOS).save(ROOT / name, optimize=True)
            print("wrote", name)
    master.resize((256, 256), Image.LANCZOS).save(
        ROOT / "agent/src-tauri/icons/icon.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 256)]
    )
    print("wrote agent/src-tauri/icons/icon.ico")


if __name__ == "__main__":
    main()
