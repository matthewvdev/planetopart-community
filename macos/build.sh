#!/bin/bash
# Local ad hoc development build. No identity, store archive or upload.
set -euo pipefail
cd "$(dirname "$0")"
BASE="$(cd .. && pwd)"
EDITOR="$BASE/app/standalone/index.html"
if [[ ! -f "$EDITOR" ]]; then
  echo "Run npm run standalone in app/ first." >&2
  exit 1
fi
out="$PWD/build"
mkdir -p "$out/modules"
work="$(mktemp -d "$out/local.XXXXXX")"
app="$work/PlaneToPart Local.app"
assets="$app/Contents/Resources"
mac="$app/Contents/MacOS"
mkdir -p "$mac" "$assets/Editor"
cp Info.plist "$app/Contents/"
cp PrivacyInfo.xcprivacy "$assets/"
cp "$EDITOR" "$assets/Editor/index.html"
cp "$BASE/THIRD-PARTY.txt" "$BASE/docs/"{LICENSE_LGPL_21,OCCT-COPYRIGHT,OCCT_LGPL_EXCEPTION}.txt "$assets/Editor/"
sdk="$(xcrun --sdk macosx --show-sdk-path)"
for arch in arm64 x86_64; do
  xcrun --sdk macosx swiftc -parse-as-library -swift-version 5 -sdk "$sdk" \
    -target "$arch-apple-macosx13.0" -module-cache-path "$out/modules" \
    -framework AppKit -framework WebKit -framework UniformTypeIdentifiers \
    -O main.swift -o "$work/host-$arch"
done
xcrun lipo -create "$work/host-arm64" "$work/host-x86_64" -output "$mac/PlaneToPart"
plutil -lint "$app/Contents/Info.plist" "$assets/PrivacyInfo.xcprivacy"
codesign --force --sign - --timestamp=none --entitlements PlaneToPart.entitlements --options runtime "$app"
codesign --verify --deep --strict --verbose=2 "$app"
xcrun lipo "$mac/PlaneToPart" -verify_arch arm64 x86_64
cmp "$assets/Editor/index.html" "$EDITOR"
printf 'Local app at %s\n' "$app"
