#!/usr/bin/env bash
# Copies the HomeOps web app (the same files the browser and the desktop app use) into
# HomeOps/www, which the iPhone app bundles. Xcode runs this before every build, and so does
# build_ipa.sh, so the app always ships the current version. HomeOps/www is git-ignored.
set -euo pipefail

IOS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$IOS_DIR/.." && pwd)"
WWW="$IOS_DIR/HomeOps/www"

for f in index.html manifest.webmanifest assets/css/app.css assets/js/local-db.js; do
  if [[ ! -f "$ROOT/$f" ]]; then
    echo "error: $ROOT/$f not found. The ios folder must stay inside the HomeOps project." >&2
    exit 1
  fi
done

mkdir -p "$WWW"
find "$WWW" -mindepth 1 -maxdepth 1 ! -name .keep -exec rm -rf {} +
cp "$ROOT/index.html" "$ROOT/manifest.webmanifest" "$WWW/"
cp -R "$ROOT/assets" "$WWW/assets"
# Not used in the app: the service worker (the app's files are already on the phone)
echo "Copied the web app into $WWW ($(find "$WWW" -type f | wc -l | tr -d ' ') files)"
