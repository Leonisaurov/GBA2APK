#!/usr/bin/env bash
# Compare the Player libs in a Maker APK (or staging directory) with a fresh
# build from the current native sources. Uses the same pinned core/NDK inputs
# as build-direct-native.sh; needs no APK signing key or Android device.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
input="$(realpath "${1:?Pass a Maker APK or a staging directory with both Player ABIs}")"
out="$(mktemp -d)"
trap 'rm -rf -- "$out"' EXIT
PLAYER_LIBRARIES="$out" bash "$here/build-direct-native.sh" arm64-v8a x86_64
python3 - "$out" "$input" <<'PY'
from contextlib import ExitStack
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from sys import argv
from zipfile import ZipFile

fresh, supplied = map(Path, argv[1:])
with ExitStack() as resources:
    player = None
    if not supplied.is_dir():
        maker = resources.enter_context(ZipFile(supplied))
        if maker.namelist().count('assets/player.apk') != 1:
            raise SystemExit('Expected exactly one embedded Player APK')
        player = resources.enter_context(ZipFile(BytesIO(maker.read('assets/player.apk'))))
    mismatches = []
    for abi in ('arm64-v8a', 'x86_64'):
        lib = f'{abi}/libmain.so'
        expected = sha256((fresh / lib).read_bytes()).hexdigest()
        if player is not None:
            name = 'lib/' + lib
            if player.namelist().count(name) != 1:
                mismatches.append(f'{abi}: expected exactly one libmain.so')
                continue
            actual = sha256(player.read(name)).hexdigest()
        else:
            path = supplied / lib
            if not path.is_file():
                mismatches.append(f'{abi}: missing libmain.so')
                continue
            actual = sha256(path.read_bytes()).hexdigest()
        if actual != expected:
            mismatches.append(f'{abi}: staged {actual}, fresh {expected}')
        else:
            print(f'Matched fresh native Player {abi}: {actual}')
    if mismatches:
        raise SystemExit('Player native files do not match current source/build inputs:\n' + '\n'.join(mismatches))
PY
