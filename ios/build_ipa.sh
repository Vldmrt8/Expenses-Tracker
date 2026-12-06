#!/usr/bin/env bash
# Builds the HomeOps iPhone app (needs macOS with Xcode; GitHub Actions runs it for you, see README).
#   ./build_ipa.sh unsigned                      → build_out/HomeOps-<version>-unsigned.ipa
#                                                  for Sideloadly / AltStore, which sign it with your Apple ID
#   TEAM_ID=ABCDE12345 ./build_ipa.sh ad-hoc     → a signed IPA (also: development, app-store);
#                                                  needs an Apple Developer account
set -euo pipefail

MODE="${1:-unsigned}"
IOS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$IOS_DIR/HomeOps.xcodeproj"
SCHEME="HomeOps"
OUT_DIR="$IOS_DIR/build_out"
VERSION="$(sed -n 's/.*MARKETING_VERSION = \(.*\);/\1/p' "$PROJ/project.pbxproj" | head -1)"

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

echo "[1/3] Copying the web app into the iOS project..."
/bin/bash "$IOS_DIR/sync_web.sh"

if [[ "$MODE" == "unsigned" ]]; then
  echo "[2/3] Building HomeOps $VERSION (Release, iPhone, unsigned)..."
  xcodebuild \
    -project "$PROJ" \
    -scheme "$SCHEME" \
    -configuration Release \
    -sdk iphoneos \
    -destination "generic/platform=iOS" \
    -derivedDataPath "$OUT_DIR/DerivedData" \
    CODE_SIGNING_ALLOWED=NO \
    CODE_SIGNING_REQUIRED=NO \
    CODE_SIGN_IDENTITY="" \
    build

  echo "[3/3] Packaging the IPA..."
  APP="$OUT_DIR/DerivedData/Build/Products/Release-iphoneos/HomeOps.app"
  [[ -d "$APP/www" ]] || { echo "error: the app has no www folder (web files missing)" >&2; exit 1; }
  mkdir -p "$OUT_DIR/Payload"
  cp -R "$APP" "$OUT_DIR/Payload/"
  IPA="HomeOps-$VERSION-unsigned.ipa"
  (cd "$OUT_DIR" && zip -qry "$IPA" Payload)
  echo "SUCCESS: $OUT_DIR/$IPA"
  ls -lh "$OUT_DIR/$IPA"
  exit 0
fi

if [[ -z "${TEAM_ID:-}" ]]; then
  echo "error: set TEAM_ID=<your 10-character Apple Developer Team ID>, or run './build_ipa.sh unsigned'." >&2
  exit 1
fi

echo "[2/3] Archiving HomeOps $VERSION (team $TEAM_ID)..."
xcodebuild archive \
  -project "$PROJ" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination "generic/platform=iOS" \
  -archivePath "$OUT_DIR/HomeOps.xcarchive" \
  -allowProvisioningUpdates \
  DEVELOPMENT_TEAM="$TEAM_ID"

PLIST="$OUT_DIR/ExportOptions.resolved.plist"
sed "s|<string>ad-hoc</string>|<string>${MODE}</string>|" "$IOS_DIR/ExportOptions.plist" > "$PLIST"

echo "[3/3] Exporting the signed IPA ($MODE)..."
xcodebuild -exportArchive \
  -archivePath "$OUT_DIR/HomeOps.xcarchive" \
  -exportPath "$OUT_DIR/ipa" \
  -exportOptionsPlist "$PLIST" \
  -allowProvisioningUpdates

echo "SUCCESS: signed IPA in $OUT_DIR/ipa"
ls -lh "$OUT_DIR/ipa"
