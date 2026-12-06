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

TOP = (0x1A, 0x77, 0x4F)  # gradient from logo.svg
BOTTOM = (0x11, 0x3E, 0x2D)
MINT = (0x6B, 0xE5, 0xAE)
WHITE = (255, 255, 255)


def draw_logo(size, rounded):
    s = size * SS
    k = s / 512  # logo.svg is drawn on a 512 grid
    gradient = Image.new("RGB", (1, 256))
    for y in range(256):
        t = y / 255
        gradient.putpixel((0, y), tuple(round(a + (b - a) * t) for a, b in zip(TOP, BOTTOM)))
    img = gradient.resize((s, s), Image.BILINEAR).convert("RGBA")
    d = ImageDraw.Draw(img)

    # Roof: M120 250 L256 132 L392 250, stroke 44, round caps and joins
    pts = [(120 * k, 250 * k), (256 * k, 132 * k), (392 * k, 250 * k)]
    r = 22 * k  # half the stroke width
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        length = ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.5
        nx, ny = -(y2 - y1) / length * r, (x2 - x1) / length * r
        d.polygon([(x1 + nx, y1 + ny), (x2 + nx, y2 + ny), (x2 - nx, y2 - ny), (x1 - nx, y1 - ny)], fill=MINT)
    for x, y in pts:  # round caps and the round join
        d.ellipse((x - r, y - r, x + r, y + r), fill=MINT)

    # Two lines of the "list": rects at y 282 and 346, height 36, rx 18
    d.rounded_rectangle((164 * k, 282 * k, 348 * k, 318 * k), radius=18 * k, fill=WHITE)
    faded = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(faded).rounded_rectangle((164 * k, 346 * k, 284 * k, 382 * k), radius=18 * k, fill=WHITE + (179,))
    img = Image.alpha_composite(img, faded)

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
