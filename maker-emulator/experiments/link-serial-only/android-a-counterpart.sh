#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ "$#" -lt 2 ]]; then
    echo 'Usage: prepare WORK | listen-sdk WORK | listen-local WORK | join-local WORK PRIVATE_INVITE_FILE' >&2
    exit 64
fi
umask 077
mode="$1"; home="$2"
case "$mode" in
prepare)
    : "${MGBA_SOURCE:?Set exact pinned Maker mGBA source path}"
    : "${MGBA_PIC:?Set host libmgba.a built with CMAKE_POSITION_INDEPENDENT_CODE=ON}"
    : "${GBA_LLVM:?Set ARM-capable clang/lld/objcopy directory}"
    : "${JNI_HEADERS:?Set directory containing jni.h}"
    # A workspace must be fresh. Never overwrite anyone's existing assets.
    mkdir "$home"; home="$(cd "$home" && pwd)"
    tests=../../player/native/tests
    native=../../player/native
    src=../../player/src/main/java/com/gitsnup/mgbaandroid
    if [[ -d "$JNI_HEADERS/linux" ]]; then extra=(-I"$JNI_HEADERS/linux"); else extra=(); fi
    bash build-android-a-fixtures.sh "$home"
    "${CC:-cc}" -std=c11 -fPIC -shared -D_GNU_SOURCE -DMAKER_LINK -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 \
        -Wall -Wextra -Werror -I"$MGBA_SOURCE/include" -I"$MGBA_PIC/include" -I"$JNI_HEADERS" "${extra[@]}" \
        "$native/direct_link.c" "$native/direct_link_jni.c" "$tests/direct_link_host_jni.c" \
        "$MGBA_PIC/libmgba.a" -pthread -lm -o "$home/link.so"
    "${JAVAC:-javac}" --release 8 -d "$home" "$src"/DirectLink{Owner,Native}.java \
        "$src"/DirectLan{Tls,Wire,Channel}.java "$tests/DirectLinkHostTest.java" DirectLinkFixturePeer.java
    ;;
listen-sdk|listen-local|join-local)
    home="$(cd "$home" && pwd)"
    if [[ "$mode" == "join-local" ]]; then
        role=1; name=guest
        : "${3:?Supply private loopback invite file}"
        invite="$3"
    else role=0; name=host; invite=
    fi
    control="$home/$name"
    mkdir "$control"
    cp "$home/link-a-role$role.gba" "$control/cart.gba"
    if [[ "$role" == 0 ]]; then
        "${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias test -dname CN=EphemeralMakerAVDFixture \
            -validity 1 -storetype PKCS12 -keystore "$control/lab-key.p12" -storepass lab-only-password >/dev/null 2>&1
        trap 'rm -f -- "$control/lab-key.p12" "$control/invite.txt"' EXIT
    fi
    timeout 270 "${JAVA:-java}" -ea -cp "$home" com.gitsnup.mgbaandroid.DirectLinkFixturePeer "$home" "$control" "$mode" "$invite"
    ;;
*) echo "Unknown mode: $mode" >&2; exit 64 ;;
esac
