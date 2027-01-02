#!/bin/bash
# build-fakes.sh OUT_DIR   Two stand-in apps. fakevideo: a video app that floats (picture-in-picture) and plays on in
# the background, under TikTok's package name so DopaDam guards it by itself. fakechat: a chat with links to it.
# Needs ANDROID_HOME, a JDK and the debug keystore.
set -e
cd "$(dirname "$0")"; mkdir -p "$1"; OUT="$(realpath "$1")"
B=$(ls -d "$ANDROID_HOME"/build-tools/* | tail -1); J=$(ls "$ANDROID_HOME"/platforms/*/android.jar | tail -1)
for app in fakevideo fakechat; do
  O="$OUT/$app.tmp"; mkdir -p "$O"
  "$B/aapt2" link -o "$O/a.apk" -I "$J" --manifest "$app/AndroidManifest.xml"
  javac -nowarn -source 11 -target 11 -cp "$J" -d "$O/classes" "$app"/*.java
  find "$O/classes" -name "*.class" -print0 | xargs -0 "$B/d8" --lib "$J" --min-api 31 --output "$O"
  (cd "$O" && zip -q a.apk classes.dex)
  "$B/zipalign" -f 4 "$O/a.apk" "$O/b.apk"
  "$B/apksigner" sign --ks ~/.android/debug.keystore --ks-pass pass:android --out "$OUT/$app.apk" "$O/b.apk"
done
