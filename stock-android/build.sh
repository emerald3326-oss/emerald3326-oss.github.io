#!/bin/sh
# APK 빌드. 필요: android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange, JDK
# 사용: KEYSTORE=<키파일> KEYPASS=<비밀번호> ./build.sh <출력.apk>
set -eu
cd "$(dirname "$0")"
: "${KEYSTORE:?}" "${KEYPASS:?}"
OUT=$(realpath -m "${1:-mystock.apk}")
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
T=$(mktemp -d)
mkdir "$T/classes"
javac -nowarn --release 8 -encoding utf-8 -cp "$JAR" -d "$T/classes" src/kr/mystock/note/*.java
dalvik-exchange --dex --min-sdk-version=26 --output="$T/classes.dex" "$T/classes"
aapt package -f -M AndroidManifest.xml -S res -A assets -I "$JAR" --min-sdk-version 26 --target-sdk-version 34 -F "$T/raw.apk"
(cd "$T" && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 "$T/raw.apk" "$T/aligned.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --out "$OUT" "$T/aligned.apk"
rm -rf "$T" "$OUT.idsig"
echo "$OUT"
