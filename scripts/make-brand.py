"""Build brand assets for Sakib Gait Analyzer from the owner-supplied logo.

Usage: python scripts/make-brand.py "G:/ZZZ/58/Profile 2.png"
Outputs:
  app/assets/logo.png            (report + app UI logo)
  app/assets/icon.png            (256 px favicon/icon)
  build/icon.png, build/icon.ico (Electron window + Windows installer icon)
  android mipmap-*/ic_launcher*.png
  app/js/brand.js                (locked copy of logo + copyright strings)
"""
import base64
import io
import os
import sys

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1] if len(sys.argv) > 1 else r"G:/ZZZ/58/Profile 2.png"

BRAND = {
    "appName": "Sakib Gait Analyzer",
    "reportName": "Sakib Gait Report",
    "owner": "S M Nazmuz Sakib",
    "copyright": "\u00a9 2026 S M Nazmuz Sakib. All rights reserved.",
    "inspired": "Inspired by the undergraduate thesis of S M Nazmuz Sakib \u2014 \u201cComparing Artificial Intelligence Models for Video-Based Gait and Movement Pattern Analysis\u201d.",
}


def cover(img, size):
    img = img.convert("RGBA")
    w, h = img.size
    s = max(size / w, size / h)
    nw, nh = max(size, round(w * s)), max(size, round(h * s))
    img = img.resize((nw, nh), Image.LANCZOS)
    left = (nw - size) // 2
    top = (nh - size) // 2
    return img.crop((left, top, left + size, top + size))


def rounded_mask(size, radius):
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return m


def circle_mask(size):
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    d.ellipse((0, 0, size - 1, size - 1), fill=255)
    return m


def make_icon(logo, size, radius_frac=0.22, round_icon=False):
    # teal -> blue diagonal gradient background
    bg = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    c1 = (20, 184, 166)
    c2 = (3, 105, 161)
    px = bg.load()
    for y in range(size):
        for x in range(size):
            t = min(1.0, (x * 0.55 + y * 0.9) / (size * 1.45))
            px[x, y] = (
                round(c1[0] + (c2[0] - c1[0]) * t),
                round(c1[1] + (c2[1] - c1[1]) * t),
                round(c1[2] + (c2[2] - c1[2]) * t),
                255,
            )
    inset = max(2, round(size * 0.07))
    inner = size - inset * 2
    photo = cover(logo, inner)
    if round_icon:
        # full-bleed circular portrait with a thin ring
        photo = cover(logo, size - max(2, round(size * 0.06)) * 2)
        psize = photo.size[0]
        bg.paste(photo, ((size - psize) // 2, (size - psize) // 2), circle_mask(psize))
        ring_w = max(2, round(size * 0.035))
        d = ImageDraw.Draw(bg)
        d.ellipse((ring_w // 2, ring_w // 2, size - 1 - ring_w // 2, size - 1 - ring_w // 2), outline=(255, 255, 255, 230), width=ring_w)
        out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        out.paste(bg, (0, 0), circle_mask(size))
        return out
    mask = rounded_mask(inner, max(3, round(inner * radius_frac)))
    bg.paste(photo, (inset, inset), mask)
    # white rounded frame
    d = ImageDraw.Draw(bg)
    bw = max(1, round(size * 0.012))
    d.rounded_rectangle((inset - bw // 2, inset - bw // 2, inset + inner + bw // 2 - 1, inset + inner + bw // 2 - 1),
                        radius=max(3, round(inner * radius_frac)) + bw, outline=(255, 255, 255, 235), width=bw)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(bg, (0, 0), rounded_mask(size, max(4, round(size * radius_frac))))
    return out


def save(img, rel):
    p = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    img.save(p, "PNG", optimize=True)
    print("wrote", rel, img.size)


def main():
    if not os.path.exists(SRC):
        raise SystemExit("Logo file not found: " + SRC)
    logo = Image.open(SRC).convert("RGBA")
    print("source logo:", SRC, logo.size)

    # 1. logo used by the app and report
    save(logo, "app/assets/logo.png")

    # 2. icons
    icon512 = make_icon(logo, 512)
    save(icon512, "build/icon.png")
    ico_path = os.path.join(ROOT, "build", "icon.ico")
    os.makedirs(os.path.dirname(ico_path), exist_ok=True)
    icon512.save(ico_path, format="ICO", sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)])
    print("wrote build/icon.ico")
    save(make_icon(logo, 256), "app/assets/icon.png")

    mip = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    for k, s in mip.items():
        save(make_icon(logo, s), f"android/app/src/main/res/mipmap-{k}/ic_launcher.png")
        save(make_icon(logo, s, round_icon=True), f"android/app/src/main/res/mipmap-{k}/ic_launcher_round.png")

    # 3. brand.js with embedded logo (works offline in app://, file:// and Android WebView)
    buf = io.BytesIO()
    # trim the logo for embedding only if it is large
    emb = logo.copy()
    if emb.size[0] > 360:
        emb.thumbnail((360, 360), Image.LANCZOS)
    emb.save(buf, "PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    lines = ["/* Sakib Gait Analyzer - brand asset (generated by scripts/make-brand.py) */",
             "(function (g) {", "  g.SAKIB_BRAND = {"]
    for k in ("appName", "reportName", "owner", "copyright", "inspired"):
        lines.append("    %s: %s," % (k, repr(BRAND[k]).replace("'", '"') if '"' not in BRAND[k] else repr(BRAND[k])))
    lines.append('    logo: "data:image/png;base64,%s",' % b64)
    lines.append('    logoFile: "assets/logo.png"')
    lines.append("  };")
    lines.append("})(typeof window !== 'undefined' ? window : globalThis);")
    js_path = os.path.join(ROOT, "app", "js", "brand.js")
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("wrote app/js/brand.js", len(b64), "b64 chars")


if __name__ == "__main__":
    main()
