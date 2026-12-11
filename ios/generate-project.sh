#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sips -z 1024 1024 ../icon.png --out SlopeBuddy/Assets.xcassets/AppIcon.appiconset/AppIcon.png >/dev/null
xcodegen generate
