#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
temp=$(mktemp -d); trap 'rm -rf -- "$temp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}javac" --release 8 -d "$temp" UsbIpRoute.java UsbIpRouteTest.java
"${j}java" -cp "$temp" com.gitsnup.mgbaandroid.linklab.UsbIpRouteTest
