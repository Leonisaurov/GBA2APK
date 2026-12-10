#!/usr/bin/env bash
set -euo pipefail
core=$(realpath -- "${1:?pass the external mGBA 0.10.5 libretro shared library}")
cd -- "$(dirname -- "$0")"
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
export PYTHONDONTWRITEBYTECODE=1
for source in 0x16000100 0x7f000100 0x80000100 0xd6000100 0x01000100 0x02010700; do
    python3 make_guest.py "$t/fixture.gba" "$source"
    GBA2APK_READ_BINARY_GRID=1 python3 run_reference.py "$core" "$t/fixture.gba" "$t" > "$t/$source"
done
python3 - "$t" <<'PY'
from pathlib import Path
import sys
directory=Path(sys.argv[1])
def read(name):
    values=[int(word,16) for word in (directory/name).read_text().split()]
    assert len(values)==36,(name,len(values))
    return values
high=read('0x16000100')
guard=0x4567
assert [high[i] for i in (0,17,18,35)]==[guard]*4
first,second=high[1:17],high[19:35]
assert first==second and first[0]!=first[1] and first==first[:2]*8,high
assert read('0x7f000100')==high
assert read('0x80000100')==read('0xd6000100')==[guard]*36
assert read('0x01000100')==[guard]*36
assert read('0x02010700')==([guard]+list(range(0x55d2,0x55d2+16))+[guard])*2
print('PASS double Thumb CpuSet, 16 halfwords/destination: high below bit 31 alternates, high with bit 31 and low preserve, WRAM copies')
PY
