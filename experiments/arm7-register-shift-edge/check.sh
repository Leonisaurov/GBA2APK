#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 || ( $# == 2 && "$2" == --mutation-control ) ]] || {
    echo "Usage: $0 TRUSTED_MGBA_0.10.5_LIBRETRO [--mutation-control]" >&2; exit 2;
}
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
core=$(realpath "$1")
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT; cd "$d"
compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
for base in 0x240 0x5e0; do
    python3 "$self/make.py" guest.gba expected.txt marks "$base"
    read -r start end n < marks
    timeout 15s python3 "$self/../arm7-adc-sbc-carry/ref.py" "$core" guest.gba marks > ref.txt
    timeout 30s node "$root/tools/recompiler.js" guest.gba 4300 --java-dir generated --profile "$root/tools/profile-empty.json" --no-cartridge --audit audit.json > emit.log
    rm guest.gba
    timeout 40s "${compiler[@]}" -d classes generated/*.java "$root"/java/src/com/gba2apk/game/*.java "$self/Probe.java"
    GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp classes com.gba2apk.game.Probe "$n" > jvm.txt
    python3 - "$base" <<'PY'
import json,sys
from pathlib import Path
audit=json.loads(Path('audit.json').read_text())
assert not audit['budgetReached'] and audit['coverage']['missingRoutes']['routes']==0
ref=Path('ref.txt').read_text().split()
jvm=Path('jvm.txt').read_text().split()
expected=[x.split() for x in Path('expected.txt').read_text().splitlines()]
assert 3*len(expected)==len(ref)==len(jvm)
bad=[]
for i,(case,*want) in enumerate(expected):
    r,j=ref[3*i:3*(i+1)],jvm[3*i:3*(i+1)]
    if r!=want or j!=want:bad.append((case,want,r,j))
for x in bad[:20]:print('mismatch (model, mGBA, JVM)',*x)
assert not bad,f'{len(bad)} mismatch(es)'
print(f'PASS: relocated {sys.argv[1]}, {len(expected)} ARM register-shift vectors, {len(ref)} exact words')
PY
    if [[ ${2:-} == --mutation-control ]]; then
        mkdir mutant-src
        cp "$root"/java/src/com/gba2apk/game/*.java mutant-src/
        python3 - <<'PYM'
from pathlib import Path
p=Path('mutant-src/Game.java')
s=p.read_text()
needle='if(reg&&a==0)return v;'
assert s.count(needle)==1
p.write_text(s.replace(needle, 'if(reg&&kind==3)a&=31; '+needle))
PYM
        timeout 40s "${compiler[@]}" -d mutant-classes generated/*.java mutant-src/*.java "$self/Probe.java"
        GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp mutant-classes com.gba2apk.game.Probe "$n" > mutant.txt
        python3 - <<'PYM'
from pathlib import Path
rows=[row.split() for row in Path('expected.txt').read_text().splitlines()]
vals=Path('mutant.txt').read_text().split()
assert len(vals)==3*len(rows)
changed=0
for i,(case,*want) in enumerate(rows):
    val,kind,c,amount=case.split(':')
    kind,c,amount=map(int,(kind,c,amount))
    val=int(val,16)
    got=vals[3*i:3*i+3]
    if kind==3 and amount and amount%32==0 and c!=val>>31:
        assert got==[want[0],f'{int(want[1],16)^0x20000000:08x}',want[2]],(case,got)
        changed+=1
    else:
        assert got==want,(case,got)
assert changed==7
print('PASS: pre-masking ROR to five bits changed only carry in the seven nonzero-multiple-of-32 witnesses')
PYM
        rm -r mutant-src mutant-classes
    fi
    rm -r generated classes audit.json
done
