from pathlib import Path
from PIL import Image, ImageDraw

out = Path(__file__).resolve().parent.parent / "data"
out.mkdir(parents=True, exist_ok=True)

img = Image.new("RGB", (240, 120), "white")
draw = ImageDraw.Draw(img)
draw.rectangle((10, 10, 230, 110), outline="black", width=2)
draw.text((24, 48), "PrettyPrint load test", fill="black")

img.save(out / "tiny.pdf", "PDF", resolution=72.0)
img.save(out / "tiny.jpg", "JPEG", quality=55, optimize=True)
img.save(out / "tiny.png", "PNG", optimize=True)

for name in ("tiny.pdf", "tiny.jpg", "tiny.png"):
    print(f"{name}: {(out / name).stat().st_size} bytes")
