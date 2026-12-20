#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sips -z 1024 1024 ../icon.png --out SlopeBuddy/Assets.xcassets/AppIcon.appiconset/AppIcon.png >/dev/null
mkdir -p Web
cp ../{achievement-badges.webp,achievement-badges-a.webp,achievement-badges-b.webp,achievement-badges-c.webp,alpine-header.webp,app.js,plus-experience.js,beech-official.webp,beech-terrain.webp,beech-thumb.webp,buddies.js,gauge-skier.webp,hatley-terrain.webp,hatley-thumb.webp,icon.png,manifest.json,resort-location.js,ski-hero.webp,styles.css,sugar-illustration.webp,sugar-runs.js,sugar-projection.js,sugar-sample.js,beech-sample.js,sugar-thumb.webp,trail-terrain.webp} Web/
cp WebBridge/{native.css,native.js,trap-door.js,marshall-hills-map.webp,buddy-empty.webp} Web/
mkdir -p Web/map-study
cp WebBridge/map-study/* Web/map-study/
cp ../index.html Web/index.html
python3 - <<'PY'
from pathlib import Path
target = Path("Web/index.html")
html = target.read_text()
html = html.replace("https://unpkg.com/react@18.3.1/umd/react.production.min.js", "react.js")
html = html.replace("https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js", "react-dom.js")
html = html.replace("</head>", '  <link rel="stylesheet" href="native.css">\n</head>')
html = html.replace('  <script src="app.js', '  <script src="native.js"></script>\n  <script src="trap-door.js"></script>\n  <script src="app.js')
target.write_text(html)
PY
download() {
  local target="$1" url="$2" digest="$3"
  if ! printf '%s  %s\n' "$digest" "$target" | shasum -a 256 -c --status 2>/dev/null; then
    curl --fail --silent --show-error --location --retry 3 "$url" --output "$target"
    printf '%s  %s\n' "$digest" "$target" | shasum -a 256 -c
  fi
}
download Web/react.js https://unpkg.com/react@18.3.1/umd/react.production.min.js d949f1c3687aedadcedac85261865f29b17cd273997e7f6b2bfc53b2f9d4c4dd
download Web/react-dom.js https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js 35f4f974f4b2bcd44da73963347f8952e341f83909e4498227d4e26b98f66f0d
download Web/map-study/three-0.128.0.min.js https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js 9274bbcec8d96168626c732b5d31c775aa8cfb7eaa0599bec0c175908a2c1ce2
# Snapshot the current approved manifest as an offline seed for the app.
# The app still refreshes this library independently of App Store builds.
curl --fail --silent --show-error --location --retry 3 --max-time 30 \
  https://slopebuddy-approved-maps.epioneer.chatgpt.site/v1/manifest --output ApprovedMapSeed.json
python3 - <<'PYSEED'
import json,re
with open('ApprovedMapSeed.json') as f:
    m=json.load(f)
assert m['schema']=='slopebuddy-map-library-v1' and re.fullmatch('[0-9a-f]{64}',m['revision'])
assert len(m['maps'])>0 and len(m['maps'])<=1000
PYSEED
xcodegen generate

