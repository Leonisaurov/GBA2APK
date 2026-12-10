#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
APK="build/signed-smoke/fixture-0.apk"
MAKER="build/manual/GBA2APK-Maker.apk"
id="$(awk 'NR==1 {print $2}' build/signed-smoke/results)"
[[ "$id" =~ ^app[.]gbamaker[.]game[.]g[0-9a-f]{16}$ ]]
adb install -r "$MAKER"
adb shell am start -W -n app.gbamaker.maker/app.gbamaker.maker.MakerActivity
adb shell pidof app.gbamaker.maker
adb install -r "$APK"
adb logcat -c
adb shell am start -W -n "$id/com.gitsnup.mgbaandroid.DirectActivity"
for i in $(seq 1 40); do
  log="$(adb logcat -d -s GbaMakerPlayer:I AndroidRuntime:E)"
  if grep -Fq 'First mGBA frame presented' <<<"$log"; then
    printf '%s\n' "$log"
    exit 0
  fi
  if grep -Fq 'FATAL EXCEPTION' <<<"$log"; then
    printf '%s\n' "$log" >&2
    exit 1
  fi
  sleep 2
done
adb logcat -d -t 250
exit 1
