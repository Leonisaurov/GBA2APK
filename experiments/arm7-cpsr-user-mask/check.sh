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
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
python3 "$self/make.py" guest.gba expected.txt marks
read -r start end n < marks
timeout 15s python3 "$self/../arm7-adc-sbc-carry/ref.py" "$core" guest.gba marks > ref.txt
timeout 30s node "$root/tools/recompiler.js" guest.gba 4300 --java-dir generated --profile "$root/tools/profile-empty.json" --no-cartridge --audit audit.json
rm guest.gba
timeout 40s "${compiler[@]}" -d classes generated/*.java "$root"/java/src/com/gba2apk/game/*.java "$self/Probe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp classes com.gba2apk.game.Probe "$n" > jvm.txt
python3 - <<'PY'
import json
from pathlib import Path
expected=[x.split() for x in Path('expected.txt').read_text().splitlines()]
ref=Path('ref.txt').read_text().split()
jvm=Path('jvm.txt').read_text().split()
assert 2*len(expected)==len(ref)==len(jvm)
audit=json.loads(Path('audit.json').read_text())
cov=audit['coverage']
assert not audit['budgetReached'] and cov['missingRoutes']['routes']==0
assert cov['instructions']['modes']['arm']['byMnemonic']['mrs']==len(expected)
assert cov['instructions']['modes']['thumb']['uniqueSites']==0
bad=[]
for i,(case,v,b) in enumerate(expected):
    r=ref[2*i:2*i+2]; j=jvm[2*i:2*i+2]
    if r!=[v,b] or j!=[v,b]:bad.append((case,[v,b],r,j))
for row in bad[:30]: print(*row)
assert not bad,f'{len(bad)} mismatch(es)'
print(f'PASS: {len(expected)} CPSR mask observations, {2*len(expected)} exact register or PSR words')
PY
if [[ ${2:-} == --mutation-control ]]; then
    # In a disposable copy only, remove the User-mode write mask guard.
    mkdir mutant-src
    cp "$root"/java/src/com/gba2apk/game/*.java mutant-src/
    python3 - <<'PYMUT'
from pathlib import Path
p=Path('mutant-src/Game.java')
text=p.read_text()
guard='if((fields&1)!=0&&mode!=0x10){'
assert text.count(guard)==1, 'mutation no longer targets exactly one guard'
p.write_text(text.replace(guard,'if((fields&1)!=0){'))
PYMUT
    timeout 40s "${compiler[@]}" -d mutant generated/*.java mutant-src/*.java "$self/Probe.java"
    GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp mutant com.gba2apk.game.Probe "$n" > mutant.txt
    python3 - <<'PYMUT'
from pathlib import Path
words=Path('mutant.txt').read_text().split()
expected=[row.split() for row in Path('expected.txt').read_text().splitlines()]
assert len(words)==2*len(expected), 'mutant guest failed to record complete results'
errors=[tag for i,(tag,cpsr,flags) in enumerate(expected) if [cpsr,flags]!=words[2*i:2*i+2]]
assert errors and all(tag.startswith('10:') for tag in errors), errors
print(f'PASS: loss of User-mode protection corrupted {len(errors)} User vectors but no System vector')
PYMUT
fi
