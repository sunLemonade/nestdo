"""Generates the Nestdo app icon source (1024x1024 PNG).

Run from the repository root:
    python scripts/generate_icon.py
    pnpm tauri icon app-icon.png
"""

from PIL import Image, ImageDraw

SIZE = 1024
SUPERSAMPLE = 2
S = SIZE * SUPERSAMPLE
VIEWBOX = 64.0
SCALE = S / VIEWBOX

START_COLOR = (0x63, 0x66, 0xF1)
END_COLOR = (0x0E, 0xA5, 0xE9)
CORNER_RADIUS = 15.0


def px(x: float, y: float) -> tuple[float, float]:
    return (x * SCALE, y * SCALE)


def make_gradient(width: int, height: int) -> Image.Image:
    small_w, small_h = 256, 256
    gradient = Image.new("RGB", (small_w, small_h))
    pixels = gradient.load()
    for y in range(small_h):
        for x in range(small_w):
            t = (x + y) / (2 * (small_w - 1))
            pixels[x, y] = tuple(
                round(START_COLOR[i] + (END_COLOR[i] - START_COLOR[i]) * t) for i in range(3)
            )
    return gradient.resize((width, height), Image.Resampling.BICUBIC)


def stroke_polyline(draw: ImageDraw.ImageDraw, points, width, fill) -> None:
    radius = width / 2
    draw.line(points, fill=fill, width=int(width), joint="curve")
    for x, y in (points[0], points[-1]):
        draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=fill)


def main() -> None:
    gradient = make_gradient(S, S)

    mask = Image.new("L", (S, S), 0)
    mask_draw = ImageDraw.Draw(mask)
    inset = 0.5 * SCALE
    mask_draw.rounded_rectangle(
        (inset, inset, S - inset, S - inset),
        radius=CORNER_RADIUS * SCALE,
        fill=255,
    )

    icon = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    icon.paste(gradient, (0, 0), mask)

    overlay = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    # Bottom arc (white at 42% opacity), a quadratic approximation of the logo path.
    arc_points = []
    p0, p1, p2 = (17.0, 44.6), (32.0, 63.0), (47.0, 44.6)
    for step in range(33):
        t = step / 32
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t**2 * p2[0]
        y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t**2 * p2[1]
        arc_points.append(px(x, y))
    stroke_polyline(draw, arc_points, 4.5 * SCALE, (255, 255, 255, 107))

    # White check mark.
    check_points = [px(19.0, 32.5), px(28.5, 42.0), px(46.0, 22.0)]
    stroke_polyline(draw, check_points, 6.5 * SCALE, (255, 255, 255, 255))

    icon = Image.alpha_composite(icon, overlay)
    icon = icon.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    icon.save("app-icon.png")
    print("wrote app-icon.png")


if __name__ == "__main__":
    main()
