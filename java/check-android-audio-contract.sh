#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")"
if (( $# > 1 )) || [[ ${1:-} != "" && ${1:-} != --strict ]]; then exit 2; fi
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
python3 - android/com/gba2apk/game/MainActivity.java tests/AndroidAudioContractProbe.java "$tmp/AndroidAudioContractProbe.java" <<'PY'
import pathlib, sys
activity, fixture, output = map(pathlib.Path, sys.argv[1:])
source = activity.read_text()
# Compile the actual method bodies, rather than silently validating a duplicated implementation.
begin = source.index("    private void playAudio(){")
end = source.index("    private void persist(){", begin)
body = source[begin:end]
template = fixture.read_text()
assert body.count("private void releaseSound()") == 1
assert template.count("// ACTIVITY_AUDIO_METHODS") == 1
output.write_text(template.replace("// ACTIVITY_AUDIO_METHODS", body))
PY
"${j}javac" --release 8 -d "$tmp" "$tmp/AndroidAudioContractProbe.java"
"${j}java" -cp "$tmp" AndroidAudioContractProbe "$@"
