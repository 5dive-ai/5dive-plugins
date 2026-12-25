#!/usr/bin/env bash
# Builds the 5dive Phone app with the Android SDK's own tools (no Gradle).
#   build.sh <out.apk> <keystore> [test <ca.pem>]
# KS_PASS is the keystore password. `test` also trusts your own test
# certificate: never give that build to an owner.
set -euo pipefail
out="$(realpath -m "$1")"; ks="$(realpath "$2")"; kind="${3:-}"; ca="$(realpath -m "${4:-none}")"
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-$HOME/android-sdk}"; BT="$SDK/build-tools/35.0.0"; JAR="$SDK/platforms/android-35/android.jar"
w="$(mktemp -d)"; trap 'rm -rf "$w"' EXIT
"$BT/aapt2" compile --dir res -o "$w/res.zip"
extra=()
if [[ "$kind" == test ]]; then
  cp -r test/res "$w/test"; mkdir -p "$w/test/raw"; cp "$ca" "$w/test/raw/test_ca.pem"
  "$BT/aapt2" compile --dir "$w/test" -o "$w/test.zip"; extra=(-R "$w/test.zip" --auto-add-overlay)
fi
"$BT/aapt2" link -o "$w/a.apk" -I "$JAR" --manifest AndroidManifest.xml --java "$w/gen" --min-sdk-version 30 \
  --target-sdk-version 35 --version-code 2 --version-name 0.2.0 "$w/res.zip" "${extra[@]}"
javac -Xlint:-options -nowarn -source 11 -target 11 -classpath "$JAR" -d "$w/cls" $(find src "$w/gen" -name '*.java')
"$BT/d8" --release --min-api 30 --lib "$JAR" --output "$w" $(find "$w/cls" -name '*.class')
( cd "$w" && zip -q a.apk classes.dex )
"$BT/zipalign" -f 4 "$w/a.apk" "$w/b.apk"
"$BT/apksigner" sign --ks "$ks" --ks-pass env:KS_PASS --out "$out" "$w/b.apk"
rm -f "$out.idsig"; ls -l "$out"
