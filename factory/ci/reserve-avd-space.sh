#!/usr/bin/env bash
# One fresh GitHub-hosted VM; the detached APK and emulator do not use the NDK.
set -Eeuo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted &&
   ${GITHUB_REPOSITORY:-} == Leonisaurov/GBA2APK &&
   ${GITHUB_REF:-} == refs/heads/respaldo-gba2apk-2026-11-30 ]] || {
    echo 'Refusing disk cleanup outside the authorized GitHub-hosted job.' >&2
    exit 2
}
: "${SMOKE_WORK:?}" "${ANDROID_HOME:?}"
mkdir -p "$SMOKE_WORK/diag" "$HOME/.android"
exec > >(tee -a "$SMOKE_WORK/diag/avd-disk.log") 2>&1
sdk=$(realpath -e -- "$ANDROID_HOME")
ndk=/usr/local/lib/android/sdk/ndk
avd="$HOME/.android"
# Check once before downloads and once after all packages the fixed action uses.
# Run 7 exhausted the previous 12-GiB preflight when the SDK install used ~6 GiB.
case "${1:-}" in
  pre-sdk) required_kib=$((15 * 1024 * 1024));;
  post-sdk)
    required_kib=$((9 * 1024 * 1024))
    if [[ -d "$avd/avd" ]]; then avd="$avd/avd"; fi
    ;;
  *) echo 'Usage: reserve-avd-space.sh pre-sdk|post-sdk' >&2; exit 2;;
esac
free_kib() { df -Pk -- "$1" | awk 'NR == 2 {print $4}'; }
enough() { local free; free=$(free_kib "$avd"); [[ "$free" =~ ^[0-9]+$ ]] && (( free >= required_kib )); }
echo 'AVD filesystem before reserve:'
df -h -- "$avd"
# Prefer disposable userdata on a separate volume. Leave room on the SDK
# volume too: sdkmanager downloads and extracts the system image there.
if [[ "$1" == pre-sdk ]] && ! enough && [[ -d /mnt && ! -L /mnt &&
                  ! -e "$avd/avd" && ! -L "$avd/avd" &&
                  "$(stat -c %d -- /mnt)" != "$(stat -c %d -- "$avd")" ]]; then
    root_free=$(free_kib "$avd")
    mount_free=$(free_kib /mnt)
    echo 'Separate /mnt filesystem before reserve:'
    df -h -- /mnt
    if [[ "$root_free" =~ ^[0-9]+$ && "$mount_free" =~ ^[0-9]+$ ]] &&
       (( root_free >= 8 * 1024 * 1024 && mount_free >= 9 * 1024 * 1024 )); then
        if data=$(sudo mktemp -d /mnt/gba2apk-avd.XXXXXX) &&
           sudo chown -- "$(id -u):$(id -g)" "$data" &&
           [[ -w "$data" ]] &&
           ln -s -- "$data" "$avd/avd"; then
            echo "AVD userdata on separate temporary filesystem: $data"
            df -h -- "$avd/avd"
            exit 0
        fi
        echo 'Separate filesystem not usable; checking same-volume fallback.'
    fi
fi
if ! enough && [[ "$sdk" == /usr/local/lib/android/sdk && -d "$ndk" &&
                    ! -L "$ndk" && "$(realpath -e -- "$ndk")" == "$ndk" &&
                    "$(stat -c %d -- "$avd")" == "$(stat -c %d -- "$ndk")" ]]; then
    # Known preinstalled Ubuntu 24.04 runner packages, not a recursive SDK
    # cleanup. Never follow links; stop as soon as the reserve is met.
    for rev in 30.0.16248370 29.0.14206865 27.3.13750724; do
        path="$ndk/$rev"
        if [[ -d "$path" && ! -L "$path" && "$(realpath -e -- "$path")" == "$path" &&
              "$(stat -c %d -- "$path")" == "$(stat -c %d -- "$avd")" ]]; then
            # Same-device bind mounts evade rm --one-file-system. Both paths
            # must be on the same covering mount (not just the same device),
            # and no mount may exist at or below the deletion target.
            avd_real=$(realpath -e -- "$avd")
            if [[ ! "$avd_real" =~ ^/[A-Za-z0-9_./-]+$ ]] || ! awk -v path="$path" -v other="$avd_real" '
                function covers(m, p) { return m == "/" || m == p || index(p, m "/") == 1 }
                NF >= 10 {
                    m = $5
                    if (m == path || index(m, path "/") == 1) bad = 1
                    if (covers(m, path) && length(m) >= plen) { pid = $1; plen = length(m) }
                    if (covers(m, other) && length(m) >= olen) { oid = $1; olen = length(m) }
                }
                END { exit !(pid && oid && pid == oid && !bad) }
            ' /proc/self/mountinfo; then
                printf 'Skipping mounted or unchecked NDK %s\n' "$rev" >&2
                continue
            fi
            printf 'Removing unused preinstalled NDK %s from disposable VM\n' "$rev"
            sudo rm -rf --one-file-system -- "$path"
        fi
        if enough; then break; fi
    done
fi
echo 'AVD filesystem after reserve:'
df -h -- "$avd"
if ! enough; then
    printf 'Insufficient space for Android SDK downloads and AVD: need %s KiB free at this stage.\n' "$required_kib" >&2
    exit 1
fi
