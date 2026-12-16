#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")"/.. && pwd)
record=false; pause=false; wall=false; directions=false
case ${1-} in
    --record) record=true; shift ;;
    --pause) pause=true; shift ;;
    --wall) wall=true; shift ;;
    --directions) directions=true; shift ;;
esac
[[ $# -ge 1 && $# -le 2 ]] || { echo "Uso: $0 [--record|--pause|--wall|--directions] snek.gba [mgba_libretro.so]" >&2; exit 2; }
if { "$pause" || "$wall" || "$directions"; } && [[ $# != 2 ]]; then
    echo "This holdout requires the pinned stock core" >&2
    exit 2
fi
rom=$(realpath -e "$1")
printf '953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140  %s\n' "$rom" | sha256sum -c -
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
j="${JAVA_HOME:+$(realpath -e "$JAVA_HOME")/bin/}"
cp -- "$rom" "$tmp/input.gba"
node "$root/tools/recompiler.js" "$tmp/input.gba" 10000 --java-dir "$tmp/gen" \
    --profile "$root/tools/profile-empty.json" --typed-crt --no-cartridge --audit "$tmp/audit.json"
rm -- "$tmp/input.gba"
# Only translated class files and validated PCM assets enter the test classpath.
# Do not let arbitrary files placed next to the generated sources become resources.
mkdir "$tmp/pcm" "$tmp/jvm"
python3 - "$tmp/gen" "$tmp/pcm" <<'PY_PCM'
import re
import shutil
import struct
import sys
from pathlib import Path

source, output = map(Path, sys.argv[1:])
for item in source.iterdir():
    name = item.name
    if item.is_symlink() or not item.is_file():
        raise SystemExit("Unexpected object in detached Java output")
    if re.fullmatch(r"Program|JavaBlock[0-9]+|NativeVideo|NativePcm", item.stem) and item.suffix == ".java":
        continue
    if not re.fullmatch(r"pcm-[0-9a-f]{8}-[01]\.wav", name):
        raise SystemExit("Unexpected file in detached Java output: " + name)
    size = item.stat().st_size
    with item.open("rb") as stream:
        header = stream.read(44)
    if len(header) != 44:
        raise SystemExit("Truncated detached PCM")
    riff, total, wave, fmt, fmt_size, encoding, chan, rate, speed, align, bits, tag, payload = struct.unpack(
        "<4sI4s4sIHHIIHH4sI", header)
    if (riff, wave, fmt, fmt_size, encoding, chan, align, bits, tag) != (
            b"RIFF", b"WAVE", b"fmt ", 16, 1, 1, 2, 16, b"data"):
        raise SystemExit("Unexpected detached PCM format")
    if total != size - 8 or payload != size - 44 or payload % 2 or not rate or speed != 2 * rate:
        raise SystemExit("Invalid detached PCM length or sample rate")
    shutil.copyfile(item, output / name)
PY_PCM
sources=("$tmp"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java
    "$root/java/tests/SnekDetachedReplay.java" "$root/experiments/snek-restart-control/Probe.java")
if command -v "${j}javac" >/dev/null; then
    "${j}javac" --release 8 -d "$tmp/classes" "${sources[@]}"
else
    "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$tmp/classes" "${sources[@]}"
fi
run_java() (
    cd -- "$tmp/jvm"
    "${j}java" -Xmx320m -XX:ActiveProcessorCount=1 "$@"
)
run_java -cp "$tmp/classes:$tmp/pcm" com.gba2apk.game.SnekDetachedReplay "$tmp"
run_java -cp "$tmp/classes:$tmp/pcm" Probe | tee "$tmp/java-wall"
if [[ $# == 2 ]]; then
    python3 "$root/tools/tests/compare_mgba.py" "$2" "$rom" "$tmp/snek-120.ppm" --frames 120 --rgb5
    python3 "$root/tools/tests/compare_mgba.py" "$2" "$rom" "$tmp/snek-198.ppm" --frames 199 --rgb5 --keys '120:8,130:0'
fi

if "$directions"; then
    bash "$root/experiments/snek-simultaneous-directions/check.sh" "${j}java"         "$tmp/classes:$tmp/pcm" "$2" "$rom" "$tmp"
fi

if "$wall"; then
    inputs="120:8,130:0,201:40,250:0"
    replay="$inputs"
    for ((frame=400;frame<=540;frame+=20)); do
        replay+=",${frame}:8,$((frame+6)):0"
    done
    oracle="$root/experiments/snek-simultaneous-directions/oracle.py"
    python3 "$oracle" "$2" "$rom" --frames 560 --wall-states --keys "$inputs" >"$tmp/stock-wall"
    python3 "$oracle" "$2" "$rom" --frames 560 --wall-states --keys "$replay" >"$tmp/stock-restart"
    python3 "$root/experiments/snek-wall-holdout/compare.py" "$tmp"
fi

if "$pause"; then
    p="$root/experiments/snek-pause-holdout"
    for route in running held resume; do
        run_java -cp "$tmp/classes:$tmp/pcm" "$p/PauseProbe.java" "$route" >"$tmp/java-$route"
        inputs="120:8,130:0"
        if [[ "$route" != running ]]; then inputs+=",248:8,254:0"; fi
        if [[ "$route" == resume ]]; then inputs+=",284:8,290:0"; fi
        python3 "$root/experiments/snek-simultaneous-directions/oracle.py" "$2" "$rom" \
            --frames 320 --keys "$inputs" >"$tmp/stock-$route"
    done
    python3 "$p/compare.py" "$tmp"
fi

if "$record"; then
    witness="$root/experiments/snek-sram-record/Probe.java"
    if command -v "${j}javac" >/dev/null; then
        "${j}javac" -d "$tmp/record" "$witness"
    else
        "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -d "$tmp/record" "$witness"
    fi
    for phase in produce reopen; do
        run_java -cp "$tmp/record:$tmp/classes:$tmp/pcm" \
            Probe "$tmp/earned.sav" "$tmp/control.sav" "$phase"
    done
    if [[ $# == 2 ]]; then
        # The pinned stock core reports a 32 KiB aperture for this fixture.
        # Refuse to discard any non-erased data from Java's 64 KiB binding.
        python3 - "$tmp" <<'PY_IN'
from pathlib import Path
import sys

root = Path(sys.argv[1])
for name in ("earned", "control"):
    data = (root / (name + ".sav")).read_bytes()
    if len(data) != 65536 or data[32768:] != bytes([255]) * 32768:
        raise SystemExit("Upper SRAM half is not erased")
    (root / (name + "-stock.sav")).write_bytes(data[:32768])
PY_IN
        for arm in earned control; do
            python3 "$root/tools/tests/compare_mgba.py" "$2" "$rom" "$tmp/stock-$arm" \
                --frames 240 --capture-frames 240 --keys '120:8,130:0' --save-file "$tmp/$arm-stock.sav"
        done
        python3 - "$tmp" <<'PY_FRAME'
from pathlib import Path
import sys

root = Path(sys.argv[1])
header = b"P6\n240 160\n255\n"

def rgb5(name):
    raw = (root / ("stock-" + name) / "frame-0240.ppm").read_bytes()
    if not raw.startswith(header) or len(raw) != len(header) + 240 * 160 * 3:
        raise SystemExit("Invalid stock frame")
    return bytes(value >> 3 for value in raw[len(header):])

earned, control = rgb5("earned"), rgb5("control")
diff = {(n // 3 % 240, n // 3 // 240) for n in range(0, len(earned), 3)
        if earned[n:n+3] != control[n:n+3]}
if diff != {(203, 4), (204, 4), (202, 8), (202, 9), (203, 10), (204, 10)}:
    raise SystemExit("Expected the saved record difference only in the HUD")
print("PASS stock mGBA reopened the Java SRAM and displayed the distinct records")
PY_FRAME

        # Stock plays both routes from cold and writes ordinary 32 KiB SRAM.
        # This markerless cart uses the legacy 64 KiB Java medium; copy the
        # proven stock aperture and represent the unavailable upper half as erased.
        for arm in food control; do
            python3 "$root/experiments/snek-simultaneous-directions/oracle.py" "$2" "$rom" \
                --frames 560 --earn-record "$arm" --save-out "$tmp/stock-earned-$arm.sav"
        done
        python3 - "$tmp" <<'PY_FROM_STOCK'
import sys
from pathlib import Path

root = Path(sys.argv[1])
for arm in ("food", "control"):
    data = (root / ("stock-earned-" + arm + ".sav")).read_bytes()
    if len(data) != 32768:
        raise SystemExit("Not an ordinary stock 32 KiB SRAM")
    (root / ("java-stock-" + arm + ".sav")).write_bytes(data + bytes([255]) * 32768)
PY_FROM_STOCK
        run_java -cp "$tmp/record:$tmp/classes:$tmp/pcm" Probe \
            "$tmp/java-stock-food.sav" "$tmp/java-stock-control.sav" reopen
        echo "PASS detached Java reopened both stock-earned records after explicit SRAM sizing"
    fi
fi
