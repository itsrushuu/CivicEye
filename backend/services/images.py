import base64
import io

from PIL import Image, ImageDraw, ImageFont, ImageOps

CATEGORY_COLORS = {
    "Pothole": ((55, 65, 81), (239, 68, 68)),
    "Open Manhole": ((67, 56, 202), (245, 158, 11)),
    "Live Wire / Broken Streetlight": ((30, 41, 59), (250, 204, 21)),
    "Fallen Branch": ((20, 83, 45), (132, 204, 22)),
    "Water Leak": ((12, 74, 110), (56, 189, 248)),
    "Garbage Dump": ((87, 83, 78), (249, 115, 22)),
    "Other": ((51, 65, 85), (148, 163, 184)),
}


def encode_image_to_data_url(
    image_bytes: bytes,
    max_width: int = 1024,
    quality: int = 75,
) -> tuple[str, bytes]:
    """Resize an image to max_width, convert to RGB JPEG, and encode as a Base64 data URL."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        img = ImageOps.exif_transpose(img)
        if img.mode != "RGB":
            img = img.convert("RGB")

        if img.width > max_width:
            new_height = max(1, int(img.height * (max_width / img.width)))
            img = img.resize((max_width, new_height), Image.Resampling.LANCZOS)

        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=quality, optimize=True)
        jpeg_bytes = buf.getvalue()

    b64 = base64.b64encode(jpeg_bytes).decode("ascii")
    return f"data:image/jpeg;base64,{b64}", jpeg_bytes


def decode_data_url(data_url: str) -> tuple[bytes, str]:
    """Decode a Base64 data URL (data:<mime>;base64,<data>) into raw bytes and MIME type."""
    if not data_url.startswith("data:") or "," not in data_url:
        raise ValueError("Image URL is not a valid Base64 data URL.")

    header, encoded = data_url.split(",", 1)
    mime_part = header[5:].split(";")[0].strip() or "image/jpeg"
    raw_bytes = base64.b64decode(encoded)
    return raw_bytes, mime_part


def _load_font(size: int):
    for candidate in (
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/arial.ttf",
        "DejaVuSans-Bold.ttf",
        "DejaVuSans.ttf",
    ):
        try:
            return ImageFont.truetype(candidate, size=size)
        except OSError:
            continue
    return ImageFont.load_default()


def _wrap_text(text: str, max_chars: int = 44) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if len(candidate) <= max_chars:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines[:3]


def generate_placeholder_data_url(
    category: str,
    title: str,
    area_label: str,
    severity: int,
    variant: str = "BEFORE",
) -> str:
    """Render an in-memory JPEG hazard placeholder and return it as a Base64 data URL."""
    width, height = 800, 600
    bg_color, accent_color = CATEGORY_COLORS.get(category, CATEGORY_COLORS["Other"])
    if variant == "AFTER":
        bg_color = (6, 78, 59)
        accent_color = (16, 185, 129)

    img = Image.new("RGB", (width, height), color=bg_color)
    draw = ImageDraw.Draw(img)

    grid_color = tuple(min(255, c + 18) for c in bg_color)
    for x in range(0, width, 40):
        draw.line([(x, 0), (x, height)], fill=grid_color, width=1)
    for y in range(0, height, 40):
        draw.line([(0, y), (width, y)], fill=grid_color, width=1)

    draw.rectangle([(0, 0), (width, 76)], fill=(15, 23, 42))
    draw.rectangle([(0, 76), (width, 82)], fill=accent_color)

    font_lg = _load_font(28)
    font_md = _load_font(22)
    font_sm = _load_font(17)

    badge_text = (
        "BEFORE PHOTO | CIVIC HAZARD"
        if variant == "BEFORE"
        else "AFTER PHOTO | REPAIR VERIFIED"
    )
    draw.text((28, 22), f"CivicEye  |  {badge_text}", fill=(248, 250, 252), font=font_md)

    draw.rounded_rectangle(
        [(36, 118), (width - 36, height - 48)],
        radius=18,
        fill=(15, 23, 42),
        outline=accent_color,
        width=3,
    )

    draw.rounded_rectangle([(64, 148), (450, 192)], radius=10, fill=accent_color)
    draw.text((80, 158), category.upper(), fill=(15, 23, 42), font=font_sm)

    right_badge = f"SEVERITY {severity}/10" if variant == "BEFORE" else "STATUS: RESOLVED"
    right_color = (
        (239, 68, 68)
        if (variant == "BEFORE" and severity >= 8)
        else (245, 158, 11)
        if variant == "BEFORE"
        else (16, 185, 129)
    )
    draw.rounded_rectangle([(width - 260, 148), (width - 64, 192)], radius=10, fill=right_color)
    draw.text((width - 242, 158), right_badge, fill=(15, 23, 42), font=font_sm)

    y_cursor = 230
    for line in _wrap_text(title, max_chars=36):
        draw.text((64, y_cursor), line, fill=(248, 250, 252), font=font_lg)
        y_cursor += 38

    draw.line([(64, 375), (width - 64, 375)], fill=(51, 65, 85), width=2)
    draw.text((64, 398), "NASHIK MUNICIPAL GEO-TAGGED CAPTURE", fill=(148, 163, 184), font=font_sm)
    for idx, line in enumerate(_wrap_text(area_label, max_chars=48)):
        draw.text((64, 432 + idx * 28), line, fill=(226, 232, 240), font=font_sm)

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=75, optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"
