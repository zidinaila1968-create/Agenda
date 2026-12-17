#!/usr/bin/env bash
# Run against a disposable Android 10+ emulator after building the test APK with its throwaway key.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
: "${SDK:?Set ANDROID_SDK_ROOT}"
BT="$SDK/build-tools/${ANDROID_BUILD_TOOLS_VERSION:-35.0.0}"
PLATFORM="$SDK/platforms/android-35/android.jar"
WORK="$ROOT/.cache/android-instrumentation"
rm -rf "$WORK"
mkdir -p "$WORK/classes" "$WORK/dex" "$WORK/package"
[[ -f "$ROOT/.cache/android-test-key.jks" ]] || { echo 'Missing throwaway build key' >&2; exit 1; }
[[ -f "$ROOT/release/MesConges-test.apk" ]] || { echo 'Build the APK first' >&2; exit 1; }
javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$PLATFORM" -d "$WORK/classes" "$ROOT/android/tests/instrumentation/SmokeInstrumentation.java"
"$BT/d8" --min-api 29 --lib "$PLATFORM" --output "$WORK/dex" $(find "$WORK/classes" -name '*.class' -print)
"$BT/aapt2" link -I "$PLATFORM" --manifest "$ROOT/android/tests/instrumentation/AndroidManifest.xml" -o "$WORK/unsigned.apk"
cp "$WORK/dex/classes.dex" "$WORK/package/classes.dex"
(cd "$WORK/package" && zip -q "$WORK/unsigned.apk" classes.dex)
"$BT/zipalign" -f 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"
"$BT/apksigner" sign --ks "$ROOT/.cache/android-test-key.jks" --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --out "$WORK/instrumentation.apk" "$WORK/aligned.apk"
"$BT/apksigner" verify "$WORK/instrumentation.apk"
adb wait-for-device
adb install -r "$ROOT/release/MesConges-test.apk"
adb install -r "$WORK/instrumentation.apk"
set +e
timeout 210 adb shell am instrument -w -r tn.mesconges.instrumentation/tn.mesconges.instrumentation.SmokeInstrumentation > "$WORK/result.txt" 2>&1
status=$?
set -e
cat "$WORK/result.txt"
if (( status != 0 )) || ! grep -q 'PASS: Android WebView, recreated JSON export, CSV, Excel, print job, Drive bridge and reminders' "$WORK/result.txt" || ! grep -q 'INSTRUMENTATION_CODE: -1' "$WORK/result.txt"; then
  echo 'Android instrumentation failed.' >&2
  exit 1
fi
