"""Insert the Umami Cloud tracking snippet into every page of the God Openly site.

Idempotent: pages that already carry the snippet are skipped.
"""
from pathlib import Path

SITE = Path("/workspace/pavel/godopenly")
SITE_ID = "d464e493-442c-46c5-b28d-50d46b27ca6b"
SNIPPET = (
    '<script defer src="https://cloud.umami.is/script.js" '
    f'data-website-id="{SITE_ID}"></script>'
)

changed = []
for path in sorted(SITE.rglob("*.html")):
    if ".git" in path.parts:
        continue
    html = path.read_text(encoding="utf-8", errors="ignore")
    if SITE_ID in html:
        continue
    if "</head>" in html:
        html = html.replace("</head>", SNIPPET + "\n</head>", 1)
    else:  # pages without a head tag still need the script
        html = SNIPPET + "\n" + html
    path.write_text(html, encoding="utf-8")
    changed.append(path.name)

print(f"обновлено страниц: {len(changed)}")
print(", ".join(changed[:12]) + (" ..." if len(changed) > 12 else ""))
