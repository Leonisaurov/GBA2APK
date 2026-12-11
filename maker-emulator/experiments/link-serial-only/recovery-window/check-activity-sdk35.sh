#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_SDK35_DIR:?Set the official Android 35 platform directory (contains android.jar and source.properties)}"
grep -Eq '^AndroidVersion.ApiLevel[[:space:]]*=[[:space:]]*35$' "$ANDROID_SDK35_DIR/source.properties"
umask 077
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/src" "$tmp/classes"
touch "$tmp/.ephemeral-player-seam"
cp -a ../../../player/src/main/java/. "$tmp/src/"
cp -a ../../../shared/src/main/java/. "$tmp/src/"
package="$tmp/src/com/gitsnup/mgbaandroid"
cp SafeRecoveryWindow.java PlayerRecoveryIngress.java "$package/"
python3 -B overlay-activity-recovery-lab.py "$package/DirectActivity.java" "$tmp"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
mapfile -d '' -t all < <(find "$tmp/src" -name '*.java' -print0)
if command -v "${j}javac" >/dev/null; then
  "${j}javac" -source 8 -target 8 -cp "$ANDROID_SDK35_DIR/android.jar" -d "$tmp/classes" "${all[@]}"
else
  "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$ANDROID_SDK35_DIR/android.jar" -d "$tmp/classes" "${all[@]}"
fi
test -s "$tmp/classes/com/gitsnup/mgbaandroid/DirectActivity.class"
echo 'PASS disposable DirectActivity, Link owner gate and lifecycle seams compile against Android SDK 35; no packaged app'
