from base64 import b64encode
from pathlib import Path


root = Path(__file__).resolve().parents[1] / "design"
html = (root / "index.html").read_text()
for name in ("dessein.svg", "tray.svg"):
    relative = f"../art/{name}"
    assert relative in html, name
    graphic = b64encode((root / relative).read_bytes()).decode("ascii")
    html = html.replace(relative, f"data:image/svg+xml;base64,{graphic}")
wallpaper = b64encode((root / "desktop-coast.jpg").read_bytes()).decode("ascii")
for name in ("composer.css", "desktop.css"):
    css = (root / name).read_text().replace('url("desktop-coast.jpg")', f'url("data:image/jpeg;base64,{wallpaper}")')
    tag = f'<link rel="stylesheet" href="{name}">'
    assert html.count(tag) == 1, tag
    html = html.replace(tag, f"<style>\n{css}</style>")

script = '<script defer src="desktop.js"></script>'
assert html.count(script) == 1 and html.count("</body>") == 1
html = html.replace(script, "").replace("</body>", f'<script>\n{(root / "desktop.js").read_text()}</script>\n</body>')
html = html.replace("'self' ", "")
output = root / "Dessein.html"
output.write_text(html)
print(f"{output.name}: {output.stat().st_size:,} bytes")
