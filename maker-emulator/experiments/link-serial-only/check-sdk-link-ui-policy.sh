#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${JAVA_HOME:?}"
umask 077
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
"$JAVA_HOME/bin/javac" -source 8 -target 8 -Xlint:-options -d "$work" \
    ui-helper/GuestEditorPolicy.java GuestEditorPolicyTest.java
"$JAVA_HOME/bin/java" -cp "$work" app.gbamaker.linklabui.GuestEditorPolicyTest
# Instrumentation must never submit/click a control or use the clipboard.
if grep -Eq 'ACTION_CLICK|dispatchGesture|ClipboardManager|startActivity' ui-helper/GuestEditInstrumentation.java; then
    echo 'Unexpected UI capability in isolated EditText helper.' >&2; exit 1
fi
