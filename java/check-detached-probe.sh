#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then
    compiler=("${j}javac" --release 8)
else
    compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8)
fi
unset GBA2APK_REQUIRE_DETACHED GBA2APK_RESUME GBA2APK_EXPECT_ROM_SHA256
node - "$d/input.gba" <<'NODE'
const b=Buffer.alloc(0x300);
b.writeUInt32LE(0xea00007e,0);
b[0xb2]=0x96;
b.writeUInt32LE(0xeafffffe,0x200);
require("node:fs").writeFileSync(process.argv[2],b);
NODE
RECOMP_BLOCKS=100 bash "$root/java/probe-detached.sh" "$d/input.gba" "$d/probe" 2
marker='GBA2APK_DETACHED_COMPLETE frames=2'
grep -Fxq "$marker" "$d/probe/run.log"
grep -Fq 'Completó los cuadros solicitados' "$d/probe/status.txt"
test ! -s "$d/probe/runtime-empty" && test -s "$d/probe/last.ppm"
node "$root/tools/recompiler.js" "$d/input.gba" 100 --java-dir "$d/normal" \
    --profile "$root/tools/profile-empty.json" >/dev/null
"${compiler[@]}" -d "$d/normal-classes" "$d"/normal/*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java" 2>"$d/compile.log"
headless(){ "${j}java" -cp "$1" com.gba2apk.game.Headless "${@:2}"; }
expect_failure(){
    local log=$1;shift
    if "$@" > "$log" 2>&1; then echo "Falló el control negativo: $log" >&2;return 1;fi
    ! grep -Fq 'GBA2APK_DETACHED_COMPLETE' "$log"
}
headless "$d/normal-classes" "$d/input.gba" --raw 2 >"$d/normal.log"
grep -q '^FRAME 2 ' "$d/normal.log"
! grep -Fq 'GBA2APK_DETACHED_COMPLETE' "$d/normal.log"
expect_failure "$d/normal-strict.log" env GBA2APK_REQUIRE_DETACHED=1 "${j}java" \
    -cp "$d/normal-classes" com.gba2apk.game.Headless "$d/probe/runtime-empty" --raw 2
grep -Fq 'clases sin cartucho y entrada de cero bytes' "$d/normal-strict.log"
expect_failure "$d/nonempty.log" env GBA2APK_REQUIRE_DETACHED=1 "${j}java" \
    -cp "$d/probe/classes" com.gba2apk.game.Headless "$d/input.gba" --raw 2
grep -Fq 'clases sin cartucho y entrada de cero bytes' "$d/nonempty.log"
expect_failure "$d/after-frames.log" env GBA2APK_REQUIRE_DETACHED=1 "${j}java" \
    -cp "$d/probe/classes" com.gba2apk.game.Headless "$d/probe/runtime-empty" --raw 2 "$d"
grep -q '^FRAME 2 ' "$d/after-frames.log"
# A launcher that exits zero but loses the completion line must not
# leave a success status in the cold probe.
mkdir -p "$d/launcher/bin"
export REAL_JAVA=$(command -v "${j}java")
cat > "$d/launcher/bin/java" <<'SH'
#!/usr/bin/env bash
set -o pipefail
if [[ "$*" == *com.gba2apk.game.Headless* ]]; then
    "$REAL_JAVA" "$@" | grep -Fv GBA2APK_DETACHED_COMPLETE
else
    exec "$REAL_JAVA" "$@"
fi
SH
chmod +x "$d/launcher/bin/java"
if command -v "${j}javac" >/dev/null; then
    ln -s "$(realpath "$(command -v "${j}javac")")" "$d/launcher/bin/javac"
fi
expect_failure "$d/no-marker.log" env JAVA_HOME="$d/launcher" RECOMP_BLOCKS=100 \
    bash "$root/java/probe-detached.sh" "$d/input.gba" "$d/no-marker" 2
grep -Fq 'No se confirmó la ejecución desligada' "$d/no-marker/status.txt"
echo 'PASS contrato compilado y archivo vacío; modo normal intacto; sin marcador tras error de salida'
