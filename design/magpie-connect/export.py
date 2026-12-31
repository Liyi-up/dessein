import base64
import mimetypes
import re
from pathlib import Path


source = Path(__file__).resolve().parent


def embed(path):
    mime = mimetypes.guess_type(path.name)[0]
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode('ascii')}"


def style(match):
    path = source / match[1]
    css = re.sub(r'url\("([^"]+)"\)', lambda asset: f'url("{embed(path.parent / asset[1])}")', path.read_text())
    return f"<style>\n{css}</style>"


page = (source / "index.html").read_text()
page = re.sub(r'<link rel="stylesheet" href="([^"]+)">', style, page)
page = re.sub(r'<script src="([^"]+)"></script>', lambda match: f"<script>\n{(source / match[1]).read_text()}</script>", page)
page = re.sub(r'(<img [^>]*?src=")([^"]+)', lambda match: match[1] + embed(source / match[2]), page)
page = page.replace("'self' ", "")
target = source.parent / "Magpie.html"
target.write_text(page)
print(target)
