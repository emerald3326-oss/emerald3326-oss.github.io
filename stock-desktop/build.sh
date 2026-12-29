#!/bin/sh
# Windows용 실행 파일 묶음(zip) 만들기. 사용: ./build.sh <출력.zip>
set -eu
cd "$(dirname "$0")"
OUT=$(realpath -m "${1:-mystock-windows.zip}")
OLDDIR=$(pwd)
T=$(mktemp -d)
mkdir "$T/app"
cp package.json main.js preload.js ../stock-android/assets/index.html "$T/app/"
(cd "$T" && npx -y @electron/packager@18 app MyStockNote --platform=win32 --arch=x64 --electron-version=38.2.0 --icon="$OLDDIR/icon.ico" --out=dist >/dev/null)
rm -f "$OUT"
(cd "$T/dist" && zip -qr -9 "$OUT" MyStockNote-win32-x64)
rm -rf "$T"
echo "$OUT"
