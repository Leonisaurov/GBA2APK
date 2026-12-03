#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
: "${SMOKE_WORK:?missing smoke workspace}"
# ReactiveCircus executes each nonempty script line via a separate sh -c.
# Keep the compound branching here rather than in its multiline input.
case "${SMOKE_FACTORY_UI:-}" in
    1)
        : "${ANDROID_HOME:?missing Android SDK}"
        exec timeout --kill-after=15s 420s python3 -B \
            "$here/../../experiments/factory-ui-synthetic/drive.py" \
            "$SMOKE_WORK" "$ANDROID_HOME/build-tools/35.0.0"
        ;;
    0)
        bash "$here/launch-factory-art.sh" "$SMOKE_WORK"
        exec timeout --kill-after=15s 130s bash "$here/android-emulator-smoke.sh" "$SMOKE_WORK"
        ;;
    *) echo "Invalid Android smoke selection: expected 0 or 1" >&2; exit 2 ;;
esac
