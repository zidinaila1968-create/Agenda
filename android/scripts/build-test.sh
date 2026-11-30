#!/usr/bin/env bash
# Rebuild a *test* APK using a locally installed official Android SDK and JDK.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
: "${SDK:?Set ANDROID_SDK_ROOT to your Android SDK directory}"
PLATFORM="$SDK/platforms/android-35/android.jar"
BT_VERSION="${ANDROID_BUILD_TOOLS_VERSION:-$(ls -1 "$SDK/build-tools" | sort -V | tail -1)}"
BT="$SDK/build-tools/$BT_VERSION"
for path in "$PLATFORM" "$BT/aapt2" "$BT/d8" "$BT/zipalign" "$BT/apksigner"; do
  [[ -e "$path" ]] || { echo "Missing SDK component: $path" >&2; exit 1; }
done
for command in java javac keytool zip python3 npm; do command -v "$command" >/dev/null || { echo "Missing: $command" >&2; exit 1; }; done
cd "$ROOT"
npm run build
WORK="$ROOT/.cache/android-test-build"
rm -rf "$WORK"
mkdir -p "$WORK/classes" "$WORK/dex" "$WORK/package/assets/web" "$ROOT/release"
javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$PLATFORM" -d "$WORK/classes" android/app/src/main/java/tn/mesconges/app/MainActivity.java
"$BT/d8" --min-api 26 --lib "$PLATFORM" --output "$WORK/dex" $(find "$WORK/classes" -name '*.class' -print)
"$BT/aapt2" compile --dir android/app/src/main/res -o "$WORK/resources.zip"
"$BT/aapt2" link -I "$PLATFORM" --manifest android/app/src/main/AndroidManifest.xml "$WORK/resources.zip" -o "$WORK/unsigned.apk"
cp -R dist/. "$WORK/package/assets/web/"
cp "$WORK/dex/classes.dex" "$WORK/package/classes.dex"
python3 - "$WORK/package/assets/web/index.html" <<'PY'
import sys
p=sys.argv[1]
with open(p,encoding='utf8') as f: html=f.read()
csp="<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; connect-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-src 'none'; base-uri 'none'\">"
with open(p,'w',encoding='utf8') as f: f.write(html.replace('<head>','<head>'+csp,1))
PY
(cd "$WORK/package" && zip -rq "$WORK/unsigned.apk" classes.dex assets)
"$BT/zipalign" -f 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"
# A throwaway development key. It is not a production signing key; keep it out of Git.
KEY="$ROOT/.cache/android-test-key.jks"
if [[ ! -e "$KEY" ]]; then
  keytool -genkeypair -keystore "$KEY" -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 3650 -dname 'CN=Mes Conges Test,O=Prototype' >/dev/null
fi
"$BT/apksigner" sign --ks "$KEY" --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --out "$ROOT/release/MesConges-test.apk" "$WORK/aligned.apk"
"$BT/apksigner" verify --verbose "$ROOT/release/MesConges-test.apk"
echo "Test APK: $ROOT/release/MesConges-test.apk"
