#!/bin/bash
# build.sh OUT_DIR   A stand-in for a video app that floats (picture-in-picture) and plays on in the background, under
# TikTok's package name so DopaDam guards it by itself. Needs ANDROID_HOME, a JDK and the debug keystore.
set -e
cd "$(dirname "$0")"; O="$1"; mkdir -p "$O"
B=$(ls -d "$ANDROID_HOME"/build-tools/* | tail -1); J=$(ls "$ANDROID_HOME"/platforms/*/android.jar | tail -1)
"$B/aapt2" link -o "$O/a.apk" -I "$J" --manifest AndroidManifest.xml
javac -nowarn -source 11 -target 11 -cp "$J" -d "$O/classes" ./*.java
"$B/d8" --lib "$J" --min-api 31 --output "$O" "$O"/classes/com/zhiliaoapp/musically/*.class
(cd "$O" && zip -q a.apk classes.dex)
"$B/zipalign" -f 4 "$O/a.apk" "$O/b.apk"
"$B/apksigner" sign --ks ~/.android/debug.keystore --ks-pass pass:android --out "$O/fakevideo.apk" "$O/b.apk"
