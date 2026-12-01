#!/usr/bin/env bash
# Android-only release for the GitHub updater (GUIDE.md, section 5), for Linux/macOS/Git Bash.
#   scripts/release.sh 1.2.0            full release (GitHub "latest")
#   scripts/release.sh 1.3.0-test1      test version (GitHub pre-release; a suffix makes it one)
#   DRY_RUN=1 scripts/release.sh 1.2.0  build and write build/release/v1.2.0/, no tag/push/release
# Before running: bump versionCode (+1) and versionName, add a "## <version>" section to
# CHANGELOG.md, commit. Needs: gh (signed in), jq, sha256sum, and BUILD_TOOLS pointing at the
# Android SDK build-tools folder (aapt2, apksigner).
# The manifest format must match ReleaseManifest.parse (schema 1) in code/core/ReleaseManifest.kt.
set -euo pipefail

# --- Adjust for your app ----------------------------------------------------------------
APP="MyApp"
MANIFEST="app-release.json"                      # = ReleaseManifest.FILE_NAME
GRADLE_TASKS=(clean test lint assembleRelease)  # your gate + the APK build
APK_BUILT="app/build/outputs/apk/release/app-release.apk"
BUILD_TOOLS="${BUILD_TOOLS:-$ANDROID_HOME/build-tools/35.0.0}"
# ------------------------------------------------------------------------------------------

V="${1:?usage: release.sh <version>}"
TAG="v$V"
[[ "$V" =~ ^[0-9]+(\.[0-9]+)+(-[0-9A-Za-z.]+)?$ ]] || { echo "Version must look like 1.2.0 or 1.3.0-test1"; exit 1; }
NOTES=$(awk -v v="## $V" 'index($0, v) == 1 { f = 1; next } /^## / { f = 0 } f' CHANGELOG.md)
[ -n "$NOTES" ] || { echo "CHANGELOG.md has no '## $V' section"; exit 1; }
if [ -z "${DRY_RUN:-}" ]; then
  [ -z "$(git status --porcelain)" ] || { echo "Commit your changes first"; exit 1; }
  [ -z "$(git tag --list "$TAG")" ] || { echo "Tag $TAG exists already"; exit 1; }
fi

./gradlew "${GRADLE_TASKS[@]}"

OUT="build/release/$TAG"; rm -rf "$OUT"; mkdir -p "$OUT"
APK="$OUT/$APP-$V.apk"; cp "$APK_BUILT" "$APK"
# Real values from the built file, not from the build script.
B="$("$BUILD_TOOLS/aapt2" dump badging "$APK")"
CODE=$(sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p" <<<"$B" | head -1)
NAME=$(sed -n "s/.*versionName='\([^']*\)'.*/\1/p" <<<"$B" | head -1)
MINSDK=$(sed -nE "s/^(minSdkVersion|sdkVersion):'([0-9]+)'.*/\2/p" <<<"$B" | head -1)
[ "$NAME" = "$V" ] || { echo "The APK says versionName $NAME, not $V"; exit 1; }
# The signing certificate must never change (GUIDE.md, D2): compare with earlier releases.
"$BUILD_TOOLS/apksigner" verify --print-certs "$APK" | grep 'SHA-256' || true

SIZE=$(wc -c < "$APK" | tr -d ' ')
SHA=$(sha256sum "$APK" | cut -d' ' -f1)
jq -n --arg tag "$TAG" --arg date "$(date +%F)" --arg notes "$NOTES" --arg name "$NAME" \
      --argjson code "$CODE" --argjson minSdk "${MINSDK:-1}" --arg asset "$(basename "$APK")" \
      --argjson size "$SIZE" --arg sha "$SHA" \
  '{schema: 1, tag: $tag, date: $date, notes: $notes,
    android: {versionCode: $code, versionName: $name, minSdk: $minSdk, asset: $asset, size: $size, sha256: $sha}}' \
  > "$OUT/$MANIFEST"
KIND=""; [[ "$V" == *-* ]] && KIND=$'Test version: shown in the app only with "Show test versions".\n\n'
printf '%s%s\n' "$KIND" "$NOTES" > "$OUT/notes.md"
ls -l "$OUT"

if [ -n "${DRY_RUN:-}" ]; then echo "Dry run: nothing tagged, pushed or released. Files in $OUT"; exit 0; fi

git tag -a "$TAG" -m "$APP $V"
git push origin HEAD
git push origin "$TAG"
FLAG=--latest; [[ "$V" == *-* ]] && FLAG=--prerelease
gh release create "$TAG" "$APK" "$OUT/$MANIFEST" --title "$APP $V" --notes-file "$OUT/notes.md" "$FLAG"
echo "Released $TAG"
