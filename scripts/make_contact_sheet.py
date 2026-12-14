from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / "shots"

FILES = [f"v12-{i:02d}-" for i in range(1, 39)] + [
    "v13-01-", "v13-02-", "v13-03-", "v13-04-", "v13-05-",
    "v13-06-", "v13-08-", "v13-09-",
]
EXPLICIT = {
    "v12-34-": "v12-34-confirm-complete-installed.png",
    "v12-33-": "v12-33-confirm-complete.png",
    "v12-29-": "v12-29-task-undo.png",
}
selected = []
for prefix in FILES:
    if prefix in EXPLICIT:
        selected.append(SHOTS / EXPLICIT[prefix])
        continue
    matches = [p for p in SHOTS.glob(prefix + "*.png") if "1280" not in p.name]
    if not matches:
        raise SystemExit(f"missing {prefix}")
    selected.append(sorted(matches)[0])

selected = [p for p in selected if p.exists()]
print("images:", len(selected))

font_path = r"C:\Windows\Fonts\msyh.ttc"
font = ImageFont.truetype(font_path, 20)
font_small = ImageFont.truetype(font_path, 16)
cols, cell_w, cell_h = 7, 360, 250
rows = (len(selected) + cols - 1) // cols
margin = 28
canvas = Image.new("RGB", (cols * cell_w + margin * 2, rows * cell_h + 96), "#0f1117")
draw = ImageDraw.Draw(canvas)
draw.text((margin, 28), f"课讯哨兵 CourseSentry · {len(selected)} 张运行截图总览", font=ImageFont.truetype(font_path, 28), fill="#ffffff")
draw.text((margin, 66), "v12 主验收 / 侧栏光感 / 完成确认 · v13 AI 执行拆解、今晚计划与对照评测", font=font_small, fill="#9aa4b2")

thumb_w, thumb_h = 324, 182
for idx, path in enumerate(selected):
    col, row = idx % cols, idx // cols
    x = margin + col * cell_w
    y = 96 + row * cell_h
    try:
        im = Image.open(path).convert("RGB")
        im.thumbnail((thumb_w, thumb_h))
        canvas.paste(im, (x + (thumb_w - im.width) // 2, y))
    except Exception as exc:
        draw.text((x + 8, y + 40), f"读取失败: {path.name}", font=font_small, fill="#f87171")
    label = path.stem
    draw.text((x + 4, y + thumb_h + 6), label, font=font_small, fill="#d7dce2")

out = ROOT / "docs" / "截图总览.png"
canvas.save(out, optimize=True)
canvas.save(SHOTS / "截图总览.png", optimize=True)
print("saved", out)

zip_path = ROOT / "docs" / "课讯哨兵-46张截图.zip"
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for p in selected:
        zf.write(p, arcname="shots/" + p.name)
    zf.writestr("截图清单.txt", "\n".join(p.name for p in selected) + "\n")
print("saved", zip_path, zip_path.stat().st_size)
