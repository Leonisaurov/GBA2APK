#!/usr/bin/env bash
set -Eeuo pipefail
work=$(realpath -e -- "$1")
apk=$(realpath -e -- "$2")
export ANDROID_AVD_HOME="$work/avds"
mkdir -p "$ANDROID_AVD_HOME" "$work"/{diag,host-data,guest-data}
sdk="${ANDROID_HOME:?}"
adb="$sdk/platform-tools/adb"
emulator="$sdk/emulator/emulator"
image='system-images;android-34;default;x86_64'
initial_data="$sdk/system-images/android-34/default/x86_64/userdata.img"
test -r "$initial_data"
host=emulator-5554
guest=emulator-5556
pids=()
adb_at(){ timeout 15s "$adb" -s "$@"; }
log(){ adb_at "$1" logcat -d -s 'GBA2APK-LINK-CI:V' 'AndroidRuntime:E' '*:S'; }
cleanup(){
    for role in "$host" "$guest"; do
        log "$role" >"$work/diag/$role-probe.log" 2>&1 || true
        adb_at "$role" shell ip -4 addr show wlan0 >"$work/diag/$role-wifi.log" 2>&1 || true
        adb_at "$role" emu kill >/dev/null 2>&1 || true
    done
    if (( ${#pids[@]} )); then kill "${pids[@]}" 2>/dev/null || true; fi
    df -h "$work" >>"$work/diag/disk.log" || true
}
trap cleanup EXIT
"$emulator" -version | tee "$work/diag/emulator-version.log"
version=$(sed -nE 's/.*version ([0-9]+\.[0-9]+\.[0-9]+).*/\1/p' "$work/diag/emulator-version.log"|head -1)
[[ -n "$version" && "$(printf '%s\n' '36.5.0' "$version" | sort -V | head -1)" == '36.5.0' ]] ||
    { echo 'This NSD test needs Android Emulator >=36.5.0; no TCP relay fallback'; exit 1; }
"$emulator" -accel-check
df -h "$work" >"$work/diag/disk.log"
"$adb" start-server
start(){
    local name=$1 serial=$2 port=$3 data=$4
    # Both AVDs reference the one installed SDK system image, not per-instance copies.
    avdmanager create avd --force --name "$name" --package "$image" --device pixel_2 <<<'no'
    printf '\ndisk.dataPartition.size=2048M\n' >>"$ANDROID_AVD_HOME/$name.avd/config.ini"
    "$emulator" -avd "$name" -port "$port" -data "$data/userdata-qemu.img" -initdata "$initial_data" \
        -memory 1536 -cores 1 -partition-size 2048 -gpu swiftshader_indirect \
        -no-window -no-snapshot -no-audio -no-boot-anim -accel on >"$work/diag/$serial-emulator.log" 2>&1 &
    pids+=("$!")
    local until=$((SECONDS+240)) boot
    while (( SECONDS<until )); do
        boot=$(timeout 5s "$adb" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)
        if [[ "$boot" == 1 ]] && adb_at "$serial" shell cmd package path android >/dev/null; then
            adb_at "$serial" shell svc wifi enable
            adb_at "$serial" shell input keyevent 82
            df -h "$work" >>"$work/diag/disk.log"
            return
        fi
        kill -0 "${pids[-1]}" || { tail -80 "$work/diag/$serial-emulator.log"; return 1; }
        sleep 2
    done
    echo "Timed out booting $serial"; return 1
}
start link-host "$host" 5554 "$work/host-data"
start link-guest "$guest" 5556 "$work/guest-data"
wifi(){
    local serial=$1 ip='' until=$((SECONDS+45))
    while ((SECONDS<until)); do
        ip=$(adb_at "$serial" shell ip -4 -o addr show dev wlan0 2>/dev/null|awk '{print $4;exit}' || true)
        if [[ "$ip" == */* ]]; then printf '%s\n' "${ip%/*}";return;fi
        sleep 1
    done
    echo "No wlan0 IPv4 on $serial" >&2;return 1
}
ip_host=$(wifi "$host"); ip_guest=$(wifi "$guest")
printf 'host=%s (%s) guest=%s (%s)\n' "$ip_host" "$host" "$ip_guest" "$guest"
[[ "$ip_host" != "$ip_guest" ]] || { echo 'Distinct Wi-Fi addresses required';exit 1; }
# No adb forward, reverse, host relay, manual-address fallback, or Bluetooth/USB.
for role in "$host" "$guest"; do
    timeout 60s "$adb" -s "$role" install -r "$apk"
    adb_at "$role" logcat -c
done
app='com.gba2apk.linkprobe/com.gba2apk.game.AndroidLanProbe'
expect(){
    local serial=$1 pattern=$2 seconds=$3 until=$((SECONDS+$3)) messages
    while ((SECONDS<until)); do
        messages=$(log "$serial")
        if grep -Eq 'FAIL |FATAL EXCEPTION' <<<"$messages"; then echo "$messages" >&2;return 1;fi
        if grep -Eq "$pattern" <<<"$messages"; then echo "$messages";return;fi
        sleep 1
    done
    echo "Timed out waiting for $pattern on $serial" >&2
    log "$serial" >&2
    return 1
}
adb_at "$host" shell am start -W -n "$app" --es role host
advertised=$(expect "$host" 'ADVERTISED GBA2APK-[0-9a-f]{8}$' 20)
id=$(sed -nE 's/.*ADVERTISED (GBA2APK-[0-9a-f]{8})$/\1/p' <<<"$advertised" | tail -1)
[[ "$id" =~ ^GBA2APK-[0-9a-f]{8}$ ]]
adb_at "$guest" shell am start -W -n "$app" --es role guest --es service "$id"
expect "$guest" "RESOLVED ${ip_host//./[.]}:[0-9]+$" 42
expect "$host" "PENDING ${ip_guest//./[.]}$" 15
adb_at "$host" shell am start -W -n "$app" --es role approve
expect "$host" 'PASS HOST 12a5 b649$' 16
expect "$guest" 'PASS GUEST 12a5 b649$' 16
echo 'PASS two Android processes over Wi-Fi DNS-SD + explicit host approval + linked multiplayer words'
