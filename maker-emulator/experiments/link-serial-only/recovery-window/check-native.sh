#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
: "${MGBA_SOURCE:?}" "${MGBA_PIC:?}" "${JNI_HEADERS:?}"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
native=../../../player/native
src=../../../player/src/main/java/com/gitsnup/mgbaandroid
extra=();if [[ -d "$JNI_HEADERS/linux" ]]; then extra=(-I"$JNI_HEADERS/linux");fi
"${CC:-cc}" -std=c11 -fPIC -shared -D_GNU_SOURCE -DMAKER_LINK -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 \
 -Wall -Wextra -Werror -I"$MGBA_SOURCE/include" -I"$MGBA_PIC/include" -I"$JNI_HEADERS" "${extra[@]}" \
 "$native/direct_link.c" "$native/direct_link_jni.c" "$native/tests/direct_link_host_jni.c" \
 "$MGBA_PIC/libmgba.a" -pthread -lm -o "$temp/link.so"
compile_cart() {
    local role="$1" triple="$2" name="$3"
    if [[ -n "${GBA_LLVM:-}" ]]; then
        "$GBA_LLVM/clang" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Os -Wall -Wextra -Werror \
            -ffreestanding -fno-builtin -nostdlib -fuse-ld=lld -Wl,-T,../rearm.ld \
            -DLOCAL_ROLE="$role" -DHOLDOUT_THREE_CABLES="$triple" ../rearm-header.s ../rearm-guest.c -o "$temp/$name.elf"
        "$GBA_LLVM/llvm-objcopy" -O binary "$temp/$name.elf" "$temp/$name.gba"
    else
        : "${GBA_AGBCC_ARM:?}" "${GBA_BINUTILS:?}"
        printf '%s\n' 'typedef unsigned short uint16_t; typedef unsigned int uint32_t; typedef unsigned char uint8_t;' > "$temp/stdint.h"
        "${CC:-cc}" -E -P -nostdinc -I"$temp" -DLOCAL_ROLE="$role" -DHOLDOUT_THREE_CABLES="$triple" ../rearm-guest.c > "$temp/$name.i"
        "$GBA_AGBCC_ARM" -O2 -o "$temp/$name.s" "$temp/$name.i" >"$temp/agbcc.log" 2>&1 || { cat "$temp/agbcc.log"; exit 1; }
        # Old GCC emits a hosted CRT hook at main; the fixture has no constructors.
        printf '\n.global __gccmain\n__gccmain:\n bx lr\n' >> "$temp/$name.s"
        "${GBA_BINUTILS}as" -mcpu=arm7tdmi -o "$temp/header.o" ../rearm-header.s
        "${GBA_BINUTILS}as" -mcpu=arm7tdmi -o "$temp/body.o" "$temp/$name.s"
        "${GBA_BINUTILS}ld" -T ../rearm.ld -o "$temp/$name.elf" "$temp/header.o" "$temp/body.o"
        "${GBA_BINUTILS}objcopy" -O binary "$temp/$name.elf" "$temp/$name.gba"
    fi
}
for role in 0 1; do
    compile_cart "$role" 0 "role$role"
    compile_cart "$role" 1 "triple$role"
    cp "$temp/role$role.gba" "$temp/unsafe$role.gba"
done
python3 -c 'import secrets,sys; sys.stdout.write(secrets.token_hex(32))' >"$temp/key.p12.pass"
"${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias test -dname CN=EphemeralMakerRecoveryFixture \
    -validity 1 -storetype PKCS12 -keystore "$temp/key.p12" -storepass:file "$temp/key.p12.pass" >/dev/null 2>&1
check_log_redaction() {
  if grep -Fq -f "$temp/key.p12.pass" "$@"; then
    echo 'Unexpected fixture value in test output (withheld)' >&2
    exit 1
  fi
}
check_argv_redaction() {
  # Inspect only the launched fixture process commands; never print them.
  if (ps -p "$1" -o args= || :) | grep -F -f "$temp/key.p12.pass" >/dev/null; then
    echo 'Unexpected fixture value in process arguments (withheld)' >&2
    exit 1
  fi
}
sources=("$src"/DirectLink{Owner,Native}.java "$src"/DirectLan{Tls,Wire,Channel}.java
  "$native/tests/DirectLinkHostTest.java" "$src/DirectCableAttempt.java" SafeRecoveryWindow.java PlayerRecoveryIngress.java
  RecoveryNativeHoldout.java RecoveryProcessHoldout.java)
if command -v "${j}javac" >/dev/null; then
  "${j}javac" --release 8 -d "$temp" "${sources[@]}"
else
  "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$temp" "${sources[@]}"
fi
if [[ ${MAKER_RECOVERY_ACTIVITY_ONLY:-0} != 1 ]]; then
  if ! timeout 40 "${j}java" -ea -cp "$temp" com.gitsnup.mgbaandroid.RecoveryNativeHoldout \
      "$temp/link.so" "$temp/key.p12" "$temp/role0.gba" "$temp/role1.gba" "$temp/unsafe0.gba" "$temp/unsafe1.gba" >"$temp/result" 2>&1; then
    check_log_redaction "$temp/result"
    tail -60 "$temp/result" >&2;exit 1
  fi
  check_log_redaction "$temp/result"
  # Native logging may interleave a prefix with a complete Java status marker.
  for marker in 'PASS sealed four old native IRQs' 'PASS late solo frame from role 0' 'PASS late solo frame from role 1'; do
    if ! grep -Fq "$marker" "$temp/result"; then tail -60 "$temp/result" >&2;exit 1;fi
  done
  sed -n 's/^.*\(PASS .*\)$/\1/p' "$temp/result"


fi
scenarios=(quiet expire leave first-cut-host first-cut-guest mode-cut-queued mode-cut-observed
           data-cut-answer data-cut-joint-unsealed data-cut-joint-sealed data-cut-joint-lost-receipt)
if [[ ${MAKER_RECOVERY_ACTIVITY_ONLY:-0} == 1 ]]; then
  scenarios=(activity-consent activity-revoked)
fi
# Each worker is a distinct JVM/native core; only loopback invitations travel via the temp directory.
for scenario in "${scenarios[@]}"; do
  mkdir "$temp/$scenario"
  for role in 0 1; do
    mkdir "$temp/$scenario/owner$role"
    cart="role$role"
    if [[ $scenario == data-cut-joint-sealed || $scenario == data-cut-joint-lost-receipt || $scenario == activity-* ]]; then cart="triple$role"; fi
    cp "$temp/$cart.gba" "$temp/$scenario/owner$role/fixture.gba"
    timeout 22 "${j}java" -ea -cp "$temp" com.gitsnup.mgbaandroid.RecoveryProcessHoldout \
      "$temp/link.so" "$temp/$scenario/owner$role/fixture.gba" "$temp/key.p12" "$role" "$scenario" "$temp/$scenario" \
      >"$temp/$scenario/result$role" 2>&1 &
    if [[ $role == 0 ]]; then host_pid=$!; else guest_pid=$!; fi
  done
  check_argv_redaction "$host_pid,$guest_pid"
  fail=0
  wait "$host_pid" || fail=1
  wait "$guest_pid" || fail=1
  check_log_redaction "$temp/$scenario/"result{0,1}
  if ((fail)); then
    # Never print rendezvous contents (the files contain ephemeral invite tokens).
    tail -n 25 "$temp/$scenario/result0" "$temp/$scenario/result1" >&2;exit 1
  fi
  for role in 0 1; do
    grep -Fq "INDEPENDENT_LINK_OK $scenario role=$role" "$temp/$scenario/result$role"
    sed -n 's/^.*\(INDEPENDENT_LINK_OK .*\)$/\1/p' "$temp/$scenario/result$role"
  done
done
