#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_SOURCE:?Exact pinned Maker mGBA source}" "${MGBA_PIC:?Host libmgba.a PIC build and includes}"
: "${JNI_HEADERS:?Host JNI headers with jni.h}" "${MGBA_ARCHIVE:?Verified source archive}"
echo "0111db2635d2c7c0756181a089f0b0ebc37bc69350bbf689a7ffd8dd0a73261b  $MGBA_ARCHIVE" | sha256sum -c -
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
src=../../src/main/java/com/gitsnup/mgbaandroid
extra=()
if [[ -d $JNI_HEADERS/linux ]]; then extra=(-I"$JNI_HEADERS/linux"); fi
"${CC:-cc}" -std=c11 -fPIC -shared -D_GNU_SOURCE -DMAKER_LINK -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 \
    -Wall -Wextra -Werror -I"$MGBA_SOURCE/include" -I"$MGBA_PIC/include" -I"$JNI_HEADERS" "${extra[@]}" \
    ../direct_link.c ../direct_link_jni.c direct_link_host_jni.c "$MGBA_PIC/libmgba.a" -pthread -lm -o "$work/link.so"
python3 - "$work/cart.gba" "$work/idle0.gba" "$work/transfer0.gba" "$work/transfer1.gba" "$work/menu0.gba" "$work/double0.gba" "$work/double1.gba" "$work/armed1.gba" "$work/menu-guest1.gba" "$work/dual1.gba" <<'PY'
import struct,sys
rom=bytearray(512)
struct.pack_into("<I",rom,0,0xea00002e)  # A32 branch to 0xC0
rom[0xa0:0xac]=b"QA LINK LOCK"
rom[0xac:0xb0]=b"QALQ"
rom[0xb0:0xb2]=b"00"
rom[0xb2]=0x96
rom[0xbd]=(-0x19-sum(rom[0xa0:0xbd]))&255
struct.pack_into("<IIIIII",rom,0xc0,0xe59f000c,0xe3a01a02,0xe1c010b0,0xeafffffe,0xe1a00000,0x04000128)
# Writes 0x2000 to SIOCNT, then loops; all bytes authored in this script.
open(sys.argv[1],"wb").write(rom)
# The authenticated rejoin fixture explicitly selects serial via RCNT
# before writing MULTI to SIOCNT, then idles without requesting transfers.
struct.pack_into("<8I",rom,0xc0,0xe59f0014,0xe3a01000,0xe1c010bc,0xe3a01a02,
                 0xe1c010b0,0xeafffffe,0xe1a00000,0x04000128)
open(sys.argv[2],"wb").write(rom)

# Authored fixture: arm standard MULTI with serial IRQ, latch a word,
# and ask the host to start one transfer only while A is held.
def branch(opcode,src,dst):
    return opcode | ((dst-src-2)&0xffffff)
for role,word in enumerate((0x1357,0x2468)):
    code=[
        0xe59f0000,  # ldr r0, =SIOCNT
        0xe3a01000, 0xe1c010bc, # clear RCNT
        0xe3a01a06, 0xe1c010b0, # set IRQ+MULTI
        0xe59f1000, 0xe1c010b2, # set SIOMLT_SEND
    ]
    if role==0:
        code += [
            0xe1d010b0, 0xe3110008, branch(0x0a000000,9,7), # wait cable ready
            0xe1d010b8, 0xe3110001, branch(0x1a000000,12,7), # wait for A (active low)
            0xe3a01a06, 0xe3811080, 0xe1c010b0, # start the clock
            0xe1d010b8, 0xe3110001, branch(0x0a000000,18,16), # wait for A release
            branch(0xea000000,19,7)
        ]
    else:
        code.append(0xeafffffe)
    literal=len(code)
    code[0]|=4*(literal-2)
    code[5]|=4*(literal+1-5-2)
    code.extend((0x04000128,word))
    struct.pack_into("<%dI"%len(code),rom,0xc0,*code)
    open(sys.argv[3+role],"wb").write(rom)

# Menu host: B exits GBA MULTI, clears the old serial IRQ and waits
# for release. Reentering increments the send word, making stale data visible.
code=[
    0xe59f0078, 0xe3a01000, 0xe1c010bc, 0xe59f3070, # SIOCNT base, RCNT, word literal
    0xe3a01a06, 0xe1c010b0, 0xe1c030b2, # select IRQ+MULTI, latch R3
    0xe1d010b8, 0xe3110002, branch(0x0a000000,9,23), # B down: leave menu
    0xe1d010b0, 0xe3110008, branch(0x0a000000,12,7), # wait ready
    0xe1d010b8, 0xe3110001, branch(0x1a000000,15,7), # wait A
    0xe3a01a06, 0xe3811080, 0xe1c010b0, # start clock
    0xe1d010b8, 0xe3110001, branch(0x0a000000,21,19), branch(0xea000000,22,7), # wait A up
    0xe3a01000, 0xe1c010b0, # leave MULTI
    0xe3a01080, 0xe1c01dba, # acknowledge old serial interrupt at IF
    0xe1d010b8, 0xe3110002, branch(0x0a000000,29,27), # wait B up
    0xe2833001, branch(0xea000000,31,4), # distinct second word
    0x04000128, 0x1357,
]
struct.pack_into("<%dI"%len(code),rom,0xc0,*code)
open(sys.argv[5],"wb").write(rom)
# Two successive clocks on a retained multiplayer cable. Each endpoint
# acknowledges IF on B; the host starts one clock per A press. This makes
# the second IRQ a fresh native observation instead of a latched first IRQ.
for role,word,target in ((0,0x1357,6),(1,0x2468,7),(0,0x2468,10)):
    code=[
        0xe59f0000, 0xe3a01000, 0xe1c010bc, 0xe3a01a06, 0xe1c010b0,
        0xe59f1000, 0xe1c010b2,
        0xe1d010b8, 0xe3110002, branch(0x1a000000,9,12),
        0xe3a01080, 0xe1c01dba, # clear serial IF through guest CPU
    ]
    if role==0:
        code += [
            0xe1d010b0, 0xe3110008, branch(0x0a000000,14,7),
            0xe1d010b8, 0xe3110001, branch(0x1a000000,17,7),
            0xe3a01a06, 0xe3811080, 0xe1c010b0,
            0xe1d010b8, 0xe3110001, branch(0x0a000000,23,21),
            branch(0xea000000,24,7),
        ]
    else:
        code.append(branch(0xea000000,12,7))
    literal=len(code)
    code[0]|=4*(literal-2)
    code[5]|=4*(literal+1-5-2)
    code.extend((0x04000128,word))
    struct.pack_into("<%dI"%len(code),rom,0xc0,*code)
    open(sys.argv[target],"wb").write(rom)

# Guest sampler: keep the original word until B, then latch a distinct
# word with the CPU while retaining the same MULTI mode and IRQ setting.
code=[
    0xe59f0000, 0xe3a01000, 0xe1c010bc, 0xe3a01a06, 0xe1c010b0,
    0xe59f1000, 0xe1c010b2,
    0xe1d010b8, 0xe3110002, branch(0x1a000000,9,7),
    0xe59f1000, 0xe1c010b2, 0xeafffffe,
]
literal=len(code)
code[0]|=4*(literal-2)
code[5]|=4*(literal+1-5-2)
code[10]|=4*(literal+2-10-2)
code.extend((0x04000128,0x2468,0x2469))
struct.pack_into("<%dI"%len(code),rom,0xc0,*code)
open(sys.argv[8],"wb").write(rom)
# True guest menu: GBA CPU receives B, first leaves serial MULTI and
# acknowledges IF, then waits for B up before reentry with a new send word.
code=[
    0xe59f0000, 0xe3a01000, 0xe1c010bc, 0xe59f3000,
    0xe3a01a06, 0xe1c010b0, 0xe1c030b2,
    0xe1d010b8, 0xe3110002, branch(0x1a000000,9,7),
    0xe3a01000, 0xe1c010b0, 0xe3a01080, 0xe1c01dba,
    0xe1d010b8, 0xe3110002, branch(0x0a000000,16,14),
    0xe2833001, branch(0xea000000,18,4),
]
literal=len(code)
code[0]|=4*(literal-2)
code[3]|=4*(literal+1-3-2)
code.extend((0x04000128,0x2468))
struct.pack_into("<%dI"%len(code),rom,0xc0,*code)
open(sys.argv[9],"wb").write(rom)

PY
compile(){
    mkdir -p "$2"
    "${JAVA:-java}" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$2" \
        "$1" "$src/DirectLinkNative.java" DirectLinkHostTest.java DirectLinkNativeOwnershipProbe.java
}
compile "$src/DirectLinkOwner.java" "$work/fixed"
timeout 20 "${JAVA:-java}" -ea -cp "$work/fixed" com.gitsnup.mgbaandroid.DirectLinkNativeOwnershipProbe \
    "$work/link.so" "$work/cart.gba" "$work/idle0.gba"
# Verify separate fresh authentication and native reattachment after real TCP/TLS disconnect.
mkdir -p "$work/reconnect"
cp "$work/idle0.gba" "$work/idle1.gba"
cp "$work/transfer0.gba" "$work/late0.gba"
cp "$work/transfer1.gba" "$work/late1.gba"
cp "$work/transfer0.gba" "$work/host-first0.gba"
cp "$work/transfer1.gba" "$work/host-first1.gba"
cp "$work/transfer1.gba" "$work/menu1.gba"
cp "$work/menu0.gba" "$work/classic0.gba"
cp "$work/menu1.gba" "$work/classic1.gba"
cp "$work/menu0.gba" "$work/slot0.gba"
cp "$work/menu1.gba" "$work/slot1.gba"
cp "$work/transfer0.gba" "$work/classic-cut0.gba"
cp "$work/transfer1.gba" "$work/classic-cut1.gba"
cp "$work/transfer0.gba" "$work/deadline0.gba"
cp "$work/transfer1.gba" "$work/deadline1.gba"
cp "$work/transfer0.gba" "$work/full-rx0.gba"
cp "$work/transfer1.gba" "$work/full-rx1.gba"
cp "$work/transfer0.gba" "$work/ordered-exit0.gba"
cp "$work/transfer1.gba" "$work/ordered-exit1.gba"
cp "$work/transfer0.gba" "$work/contender0.gba"
cp "$work/transfer1.gba" "$work/contender1.gba"
cp "$work/transfer0.gba" "$work/classic-unlink0.gba"
cp "$work/transfer1.gba" "$work/classic-unlink1.gba"
"${JAVA:-java}" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$work/fixed" -d "$work/reconnect" \
    "$src"/DirectLan{Tls,Wire,Channel}.java "$src"/Classic{TlsStream,AsyncChannel}.java DirectLinkTlsReconnectProbe.java
"${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias test -dname CN=EphemeralMakerTlsReconnect \
    -validity 1 -storetype PKCS12 -keystore "$work/key.p12" -storepass lab-only-password >/dev/null 2>&1
timeout 20 "${JAVA:-java}" -ea -cp "$work/fixed:$work/reconnect" com.gitsnup.mgbaandroid.DirectLinkTlsReconnectProbe \
    "$work/link.so" "$work/key.p12" "$work/idle0.gba" "$work/idle1.gba" "$work/transfer0.gba" "$work/transfer1.gba" "$work/late0.gba" "$work/late1.gba" \
    "$work/host-first0.gba" "$work/host-first1.gba" "$work/menu0.gba" "$work/menu1.gba" "$work/classic0.gba" "$work/classic1.gba" "$work/slot0.gba" "$work/slot1.gba" \
    "$work/classic-cut0.gba" "$work/classic-cut1.gba" "$work/deadline0.gba" "$work/deadline1.gba" "$work/full-rx0.gba" "$work/full-rx1.gba" "$work/ordered-exit0.gba" "$work/ordered-exit1.gba" \
    "$work/contender0.gba" "$work/contender1.gba" "$work/double0.gba" "$work/double1.gba" "$work/armed1.gba" "$work/menu-guest1.gba" "$work/dual1.gba" "$work/classic-unlink0.gba" "$work/classic-unlink1.gba"
if [[ -n ${BASELINE_OWNER:-} ]]; then
    mkdir "$work/old-source"
    cp -- "$BASELINE_OWNER" "$work/old-source/DirectLinkOwner.java"
    compile "$work/old-source/DirectLinkOwner.java" "$work/old"
    if timeout 20 "${JAVA:-java}" -ea -cp "$work/old" com.gitsnup.mgbaandroid.DirectLinkNativeOwnershipProbe \
        "$work/link.so" "$work/cart.gba" "$work/idle0.gba" >"$work/baseline.log" 2>&1; then
        echo 'Unexpected JNI baseline pass' >&2; exit 1
    fi
    grep -F 'java.lang.AssertionError: second owner released real native Link lock' "$work/baseline.log"
fi
