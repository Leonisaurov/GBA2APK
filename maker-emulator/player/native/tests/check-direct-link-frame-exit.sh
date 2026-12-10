#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
src=../../src/main/java/com/gitsnup/mgbaandroid
"${JAVAC:-javac}" --release 8 -d "$work" "$src"/DirectLink{Owner,Native}.java DirectLinkFrameExitTest.java
"${JAVA:-java}" -ea -cp "$work" com.gitsnup.mgbaandroid.DirectLinkFrameExitTest
