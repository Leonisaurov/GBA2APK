#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_SDK35_DIR:?path to SDK 35 platform}"
: "${JAVAC:=javac}"
jar="$ANDROID_SDK35_DIR/android.jar"
tmp="${1:-$(mktemp -d)}"
if [[ $# == 0 ]]; then trap 'rm -rf -- "$tmp"' EXIT; fi
test -d "$tmp"
touch "$tmp/.ephemeral-reader-activity"
mkdir "$tmp/java" "$tmp/classes"
cp -a ../../player/src/main/java/. ../../shared/src/main/java/. "$tmp/java/"
package="$tmp/java/com/gitsnup/mgbaandroid"
cp activity-lab/ReaderPlayerProbe.java java/{EReaderImportOwner,EReaderPlayerBoundary,EReaderRaw}.java "$package/"
python3 -B activity-lab/stage-activity.py "$package/DirectActivity.java" "$tmp"
find "$tmp/java" -name '*.java' -print > "$tmp/java.list"
"$JAVAC" --release 8 -cp "$jar" -d "$tmp/classes" @"$tmp/java.list"
test -s "$tmp/classes/com/gitsnup/mgbaandroid/ReaderPlayerProbe.class"
echo 'PASS disposable actual DirectActivity scanner probe compiles against Android SDK35'
