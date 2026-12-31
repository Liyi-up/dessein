"""Export the offline review and standalone journey diagram."""

import base64
import mimetypes
import re
import sys
from pathlib import Path


source = Path(__file__).resolve().parent
output = Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else source / "export"
output.mkdir(parents=True, exist_ok=True)
page = (source / "index.html").read_text()


def embedded(path):
    mime = mimetypes.guess_type(path.name)[0]
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode('ascii')}"


def stylesheet(match):
    path = source / match[1]
    css = re.sub(r'url\("([^"]+)"\)', lambda asset: f'url("{embedded(path.parent / asset[1])}")', path.read_text())
    return f"<style>\n{css}</style>"


page = re.sub(r'<link rel="stylesheet" href="([^"]+)">', stylesheet, page)
page = re.sub(r'<script src="([^"]+)"></script>', lambda match: f"<script>\n{(source / match[1]).read_text()}</script>", page)
page = re.sub(r'(<img src=")([^"]+)', lambda match: match[1] + embedded(source / match[2]), page)
page = page.replace("'self' ", "")
(output / "dessein-interaction.html").write_text(page)
diagram = re.search(r'<svg id="journey".*?</svg>', page, re.S)[0]
diagram = diagram.replace('viewBox="0 0 1120 760"', 'width="1120" height="760" viewBox="0 0 1120 760"')
diagram = re.sub(r' data-scene="[^"]+" role="button" tabindex="0" aria-label="[^"]+"', "", diagram)
(output / "dessein-flow.svg").write_text(diagram + "\n")
print(f"{output}/dessein-interaction.html\n{output}/dessein-flow.svg")
