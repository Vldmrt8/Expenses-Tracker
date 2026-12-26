"""
Draws the iPhone app icons from the HomeOps logo (assets/img/logo.svg), so they match it exactly:
  HomeOps/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png   square and opaque (iOS rounds it)
  HomeOps/Assets.xcassets/LaunchLogo.imageset/LaunchLogo.png    rounded, for the launch screen
Run from anywhere:  python ios/tools/make_icons.py   (needs Pillow: pip install pillow)
The output is committed, so this only needs to run again if the logo changes.
"""
from pathlib import Path

from PIL import Image, ImageDraw

IOS = Path(__file__).resolve().parent.parent
ASSETS = IOS / "HomeOps" / "Assets.xcassets"
SS = 4  # draw 4x larger, then shrink, for smooth edges

GREEN = (0x13, 0x73, 0x4A)  # colours from logo.svg
MINT = (0x4B, 0xE0, 0xA0)
WHITE = (255, 255, 255)


def draw_logo(size, rounded):
    s = size * SS
    k = s / 512  # logo.svg is drawn on a 512 grid
    img = Image.new("RGBA", (s, s), GREEN + (255,))
    d = ImageDraw.Draw(img)

    # Roof: M112 262 256 132 400 262, stroke 54, round caps and joins
    pts = [(112 * k, 262 * k), (256 * k, 132 * k), (400 * k, 262 * k)]
    r = 27 * k  # half the stroke width
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        length = ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.5
        nx, ny = -(y2 - y1) / length * r, (x2 - x1) / length * r
        d.polygon([(x1 + nx, y1 + ny), (x2 + nx, y2 + ny), (x2 - nx, y2 - ny), (x1 - nx, y1 - ny)], fill=MINT)
    for x, y in pts:  # round caps and the round join
        d.ellipse((x - r, y - r, x + r, y + r), fill=MINT)

    # Two ledger entries: M176 318H336 and M176 396H262, stroke 46, round caps
    d.rounded_rectangle((153 * k, 295 * k, 359 * k, 341 * k), radius=23 * k, fill=WHITE)
    d.rounded_rectangle((153 * k, 373 * k, 285 * k, 419 * k), radius=23 * k, fill=WHITE)

    if rounded:  # rx 120 on the 512 grid
        mask = Image.new("L", (s, s), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, s - 1, s - 1), radius=120 * k, fill=255)
        img.putalpha(mask)
    img = img.resize((size, size), Image.LANCZOS)
    return img if rounded else img.convert("RGB")  # the App Store icon must have no transparency


app_icon = ASSETS / "AppIcon.appiconset" / "AppIcon-1024.png"
launch = ASSETS / "LaunchLogo.imageset" / "LaunchLogo.png"
draw_logo(1024, rounded=False).save(app_icon, optimize=True)
draw_logo(512, rounded=True).save(launch, optimize=True)
print("Wrote", app_icon)
print("Wrote", launch)
