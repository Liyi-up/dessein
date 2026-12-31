import base64
import mimetypes
import re
from pathlib import Path


source = Path(__file__).resolve().parent


def data_url(relative):
    path = source / relative
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mimetypes.guess_type(path.name)[0]};base64,{encoded}"


page = (source / "index.html").read_text()
css = re.sub(r'url\("([^"]+)"\)', lambda match: f'url("{data_url(match[1])}")', (source / "states.css").read_text())
page = page.replace('<link rel="stylesheet" href="states.css">', f"<style>{css}</style>")
page = re.sub(r'(<img [^>]*?src=")([^"]+)', lambda match: match[1] + data_url(match[2]), page)
page = page.replace('<script src="states.js"></script>', f"<script>{(source / 'states.js').read_text()}</script>")
output = source.parent / "ConnectionStates.html"
output.write_text(page.replace("'self' ", ""))
print(output)
