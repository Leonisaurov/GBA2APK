#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
args=()
if [[ ${1:-} == --resources && $# == 1 ]]; then args=("$d/synthetic.json"); elif [[ $# != 0 ]]; then exit 2; fi
node "$root/tools/tests/cold-game-save.js" "$d/guest.gba" "${args[@]}"
node "$root/tools/recompiler.js" "$d/guest.gba" 128 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge --bios-visual --audit "$d/audit.json"
if (( ${#args[@]} )); then
    [[ $(grep -c 'installBiosDecoded(' "$d/gen/NativeBiosVisual.java") == 2 ]]
fi
sources=("$d"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java")
if command -v "${j}javac" >/dev/null; then
    "${j}javac" --release 8 -d "$d/classes" "${sources[@]}"
else
    "${j}java" com.sun.tools.javac.Main -source 8 -target 8 -d "$d/classes" "${sources[@]}"
fi
rm "$d/guest.gba"
: > "$d/empty"
[[ ! -s "$d/empty" ]]
run(){
    local name=$1; shift
    env -u GBA2APK_KEYS -u GBA2APK_LOAD_SAVE -u GBA2APK_RESUME -u GBA2APK_VERIFY_AUDIO \
        -u GBA2APK_SNAPSHOT_DIR -u GBA2APK_SNAPSHOT_FRAMES -u GBA2APK_COVERAGE_FILE \
        GBA2APK_WRITE_SAVE="$d/$name.sav" GBA2APK_CAPTURE_DIR="$d/$name-frames" GBA2APK_CAPTURE_INTERVAL=1 \
        "$@" "${j}java" -cp "$d/classes" com.gba2apk.game.Headless "$d/empty" --raw 3 > "$d/$name.log"
    grep -q '^FRAME 3 ' "$d/$name.log"
}
run fresh
run saved GBA2APK_KEYS=1:1,2:0
run resume GBA2APK_LOAD_SAVE="$d/saved.sav"
python3 - "$d" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1])
for i in range(3):
    save=bytearray((p/'saved.sav').read_bytes())
    save[i]^=1
    (p/f'bad-input-{i}.sav').write_bytes(save)
for name, payload in [('alternate-input', 3), ('bad-input-3', 4)]:
    save=bytearray((p/'saved.sav').read_bytes())
    save[1:3]=bytes((payload,payload^255))
    (p/f'{name}.sav').write_bytes(save)
PY
run alternate GBA2APK_LOAD_SAVE="$d/alternate-input.sav"
for i in 0 1 2 3; do run "bad-$i" GBA2APK_LOAD_SAVE="$d/bad-input-$i.sav"; done
python3 - "$d" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1])
def frame(s,f):
    b=(p/f'{s}-frames'/f'frame-{f:04d}.ppm').read_bytes()
    head=b'P6\n240 160\n255\n';assert b.startswith(head) and len(b)==len(head)+115200
    return bytes(x>>3 for x in b[len(head):])
def save(s):return (p/f'{s}.sav').read_bytes()
blank=save('fresh')
assert len(blank)==65536 and all(x==255 for x in blank), 'no A leaves every SRAM byte erased'
saved=save('saved')
assert saved[:3]==bytes((0x5a,2,0xfd)) and saved[3:]==blank[3:], 'only guest SRAM record written'
assert save('resume')==saved, 'cold resume without A did not rewrite record'
fresh=frame('fresh',1); continued=frame('resume',1)
assert fresh[:12]==bytes((31,0,0,0,0,0,0,0,0,0,0,0)), 'fresh red at x=0'
assert continued[:12]==bytes((0,0,0,0,0,0,0,0,31,0,0,0)), 'blue marker at saved x=2'
expected_tail=bytearray(len(fresh)-12)
if (p/'synthetic.json').is_file():
    for start,words in [(16,[0x03e0,0x7c00,0x001f,0x7fff]),(40,[0x1111]*4)]:
        for j,word in enumerate(words):
            x=(start+j)*3-12
            expected_tail[x:x+3]=bytes((word&31,word>>5&31,word>>10&31))
assert fresh[12:]==continued[12:]==expected_tail, 'typed visual resources survive cold Continue without unrelated pixels'

assert frame('saved',1)==fresh and frame('saved',2)==continued and frame('saved',3)==continued
assert frame('fresh',3)==fresh and frame('resume',3)==continued
alternate=frame('alternate',1)
assert alternate[:12]==bytes((0,0,0,0,0,0,0,0,0,0,0,31)), 'position derives from valid payload'
assert alternate[12:]==fresh[12:] and frame('alternate',3)==alternate
assert save('alternate')==(p/'alternate-input.sav').read_bytes(), 'alternate save not rewritten'
for i in range(4):
    assert frame(f'bad-{i}',1)==frame(f'bad-{i}',3)==fresh, f'invalid fixture {i} must start new game'
    assert save(f'bad-{i}')==(p/f'bad-input-{i}.sav').read_bytes(), 'no auto-write without A'
print('PASS game-owned cold SRAM: explicit A writes, valid save changes marker, corrupt/missing save starts fresh')
if (p/'synthetic.json').is_file(): print('PASS both synthesized LZ77 and RLE visual assets survive fresh and continued execution')
PY
