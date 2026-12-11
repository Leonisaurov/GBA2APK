#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d "$PWD/.tmp-host.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT
j="${JAVA_HOME:?Set JAVA_HOME to a local JDK}/bin"
android="${ANDROID_HOME:?Set ANDROID_HOME to a local Android SDK with API 35}"
export TMPDIR="$work" JAVA_TOOL_OPTIONS="-XX:-UsePerfData -Djava.io.tmpdir=$work"
mapfile -d '' all < <(find src host -name '*.java' -print0)
"$j/javac" --release 8 -d "$work/host" "${all[@]}"
"$j/java" -cp "$work/host" com.gitsnup.mgbaandroid.PlayerResumeFlowTest
mapfile -d '' main < <(find src -name '*.java' -print0)
"$j/javac" -source 8 -target 8 -cp "$android/platforms/android-35/android.jar" -d "$work/android" "${main[@]}"
echo 'PASS real Android SDK compile for the dialog/dispatcher seam (host-only run)'
