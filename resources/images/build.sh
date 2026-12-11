#!/bin/bash
# Renders the site's raster images from their SVG sources. Needs Chromium (or Google Chrome),
# Inkscape 1.x, ImageMagick 7 (`magick`) and Python 3. Run it after changing a source, from
# anywhere:
#
#   bash resources/images/build.sh
#
#   images/og-image.png             1200x630  <- resources/images/og-image.svg (the social card)
#   images/android-chrome-192x192   192, 512  <- images/favicon.svg (the rounded tile)
#   images/android-chrome-512x512
#   images/maskable-512x512.png     512       <- resources/images/maskable.svg (the manifest's maskable icon)
#   images/apple-touch-icon.png     180       <- resources/images/apple-touch-icon.svg (full square)
#   images/favicon-16x16.png        16, 32    <- images/favicon-small.svg (the shield alone)
#   images/favicon-32x32.png
#   favicon.ico                     16, 32 (favicon-small.svg) and 48 (favicon.svg)
#
# The card's text is set in Inter, the explorer's own font (css/fonts/), so a browser renders it:
# the SVG goes inline into a page that embeds those fonts, and headless Chromium takes the
# screenshot. (Inkscape lists WOFF2 fonts but cannot draw them, and no installed font may
# stand in.) The icons have no text: Inkscape renders them.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SRC="$ROOT/resources/images"
OUT="$ROOT/images"
TMP="$(mktemp -d)"
trap 'find "$TMP" -delete' EXIT

BROWSER="$(command -v chromium-browser || command -v chromium || command -v google-chrome || true)"
[ -n "$BROWSER" ] || { echo "Chromium or Google Chrome is needed for the social card" >&2; exit 1; }

# The card: a page holding the SVG inline and Inter as data: URIs, at exactly 1200x630.
python3 - "$ROOT" "$SRC/og-image.svg" "$TMP/card.html" <<'PYEOF'
import base64, sys
root, svg, out = sys.argv[1:]
faces = ''.join(
    '@font-face{font-family:Inter;font-weight:%d;src:url(data:font/woff2;base64,%s) format("woff2")}'
    % (weight, base64.b64encode(open('%s/css/fonts/Inter-%s.woff2' % (root, name), 'rb').read()).decode())
    for weight, name in ((300, 'Light'), (400, 'Regular'), (500, 'Medium'), (600, 'SemiBold'), (700, 'Bold')))
open(out, 'w').write('<!DOCTYPE html><html><head><meta charset="utf-8"><style>%s'
                     'html,body{margin:0;width:1200px;height:630px;overflow:hidden}svg{display:block}'
                     '</style></head><body>%s</body></html>' % (faces, open(svg).read()))
PYEOF
"$BROWSER" --headless=new --disable-gpu --hide-scrollbars --no-first-run --disable-extensions \
    --user-data-dir="$TMP/profile" --force-device-scale-factor=1 --window-size=1200,630 \
    --virtual-time-budget=5000 --screenshot="$TMP/card.png" "file://$TMP/card.html" >/dev/null 2>&1
[ "$(magick identify -format '%wx%h' "$TMP/card.png")" = 1200x630 ] || { echo "the card's screenshot is not 1200x630" >&2; exit 1; }
magick "$TMP/card.png" -strip -alpha off "$OUT/og-image.png"

# SVG -> PNG of the given size; then the metadata Inkscape writes is stripped.
png() {
    inkscape "$1" --export-type=png --export-filename="$TMP/out.png" -w "$2" -h "$3" >/dev/null 2>&1
    magick "$TMP/out.png" -strip "$4"
}

png "$OUT/favicon.svg"            192 192 "$OUT/android-chrome-192x192.png"
png "$OUT/favicon.svg"            512 512 "$OUT/android-chrome-512x512.png"
png "$SRC/maskable.svg"           512 512 "$OUT/maskable-512x512.png"
png "$SRC/apple-touch-icon.svg"   180 180 "$OUT/apple-touch-icon.png"
png "$OUT/favicon-small.svg"       16  16 "$OUT/favicon-16x16.png"
png "$OUT/favicon-small.svg"       32  32 "$OUT/favicon-32x32.png"
png "$OUT/favicon.svg"             48  48 "$TMP/favicon-48.png"
magick "$OUT/favicon-16x16.png" "$OUT/favicon-32x32.png" "$TMP/favicon-48.png" "$ROOT/favicon.ico"

echo "Rendered: og-image.png, android-chrome-192x192.png, android-chrome-512x512.png, maskable-512x512.png,"
echo "          apple-touch-icon.png, favicon-16x16.png, favicon-32x32.png, favicon.ico"
