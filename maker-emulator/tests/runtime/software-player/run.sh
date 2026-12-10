#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
HERE="$PWD"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
U="${MGBA_ANDROID_SRC:?Exact patched mGBA checkout}"
S="$U/src/platform/sdl"
H="${MGBA_HOST_BUILD:?Host mGBA static build directory}"
SDL="${SDL2_SRC:?SDL2 source directory}"
SMOKE="${MAKER_SMOKE_SCRIPT:-$HERE/../../../scripts/smoke-maker.py}"
python3 "$SMOKE" --fixture "$TMP/cart.gba"
gcc -std=c11 -O2 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA \
  -DUSE_PTHREADS -DHAVE_LOCALE -DHAVE_USELOCALE -DHAVE_NEWLOCALE -DHAVE_FREELOCALE \
  -DGBA_MAKER_TEST_SILENT -DGBA_MAKER_TEST_SOFTWARE -include shim.h -Iinclude -I"$SDL/include" \
  -I"$U/include" -I"$U/src" -I"$H/include" -I"$S" "$U/src/platform/android/"{android-main,android-ui}.c \
  "$S/"{sdl-audio,sdl-events}.c shim.c "$H/libmgba.a" -Wl,--wrap=SDL_RenderPresent \
  -l:libSDL2-2.0.so.0 -pthread -lm -o "$TMP/smoke"
cd "$TMP"
timeout 12s env GBA_MAKER_TEST_HOME="$PWD" HOME="$PWD" XDG_DATA_HOME="$PWD" \
  SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy ./smoke "$PWD/cart.gba"
