#!/usr/bin/env bash
# Build an Android App Bundle (.aab) for Google Play from the same sources as the APK.
# Called by build-test.sh after the APK (needs WORK, PLATFORM, BT, ROOT and the signing variables).
set -euo pipefail
: "${WORK:?}" "${PLATFORM:?}" "${BT:?}" "${ROOT:?}"
BUNDLETOOL_VERSION=1.18.3
BUNDLETOOL_SHA256=a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29
JAR="$ROOT/.cache/bundletool-$BUNDLETOOL_VERSION.jar"
if [[ ! -f "$JAR" ]]; then
  mkdir -p "$ROOT/.cache"
  curl -fsSL -o "$JAR.part" "https://github.com/google/bundletool/releases/download/$BUNDLETOOL_VERSION/bundletool-all-$BUNDLETOOL_VERSION.jar"
  echo "$BUNDLETOOL_SHA256  $JAR.part" | sha256sum -c - >/dev/null
  mv "$JAR.part" "$JAR"
fi
AAB="$WORK/aab"
rm -rf "$AAB"; mkdir -p "$AAB/base/manifest" "$AAB/base/dex" "$AAB/base/assets"
# Resources and manifest in protobuf format, as bundletool expects.
"$BT/aapt2" link --proto-format -I "$PLATFORM" --manifest "$WORK/AndroidManifest.xml" "$WORK/resources.zip" -o "$AAB/proto.apk"
(cd "$AAB" && unzip -q proto.apk -d proto)
mv "$AAB/proto/AndroidManifest.xml" "$AAB/base/manifest/AndroidManifest.xml"
mv "$AAB/proto/resources.pb" "$AAB/base/resources.pb"
if [[ -d "$AAB/proto/res" ]]; then mv "$AAB/proto/res" "$AAB/base/res"; fi
cp "$WORK/dex/classes.dex" "$AAB/base/dex/classes.dex"
cp -R "$WORK/package/assets/." "$AAB/base/assets/"
(cd "$AAB/base" && zip -qr ../base.zip .)
java -jar "$JAR" build-bundle --modules="$AAB/base.zip" --output="$AAB/unsigned.aab"
java -jar "$JAR" validate --bundle="$AAB/unsigned.aab" >/dev/null
if [[ -n "${ANDROID_KEYSTORE:-}" ]]; then
  # Upload key for Google Play = the same permanent key.
  alias=$(keytool -list -keystore "$ANDROID_KEYSTORE" -storepass:env ANDROID_KEYSTORE_PASSWORD -storetype PKCS12 | sed -n 's/^\([^,]*\),.*PrivateKeyEntry.*/\1/p' | head -n1)
  jarsigner -keystore "$ANDROID_KEYSTORE" -storetype PKCS12 -storepass:env ANDROID_KEYSTORE_PASSWORD -sigalg SHA256withRSA -digestalg SHA-256 \
    -signedjar "$ROOT/release/MesConges.aab" "$AAB/unsigned.aab" "$alias" >/dev/null
  echo "Signed App Bundle: $ROOT/release/MesConges.aab"
else
  cp "$AAB/unsigned.aab" "$ROOT/release/MesConges-unsigned.aab"
  echo "Unsigned App Bundle (no permanent key): $ROOT/release/MesConges-unsigned.aab"
fi
