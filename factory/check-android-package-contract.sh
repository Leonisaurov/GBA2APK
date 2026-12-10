#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 3 ]] || { echo "Uso: $0 aapt2 fabrica.apk juego.apk" >&2; exit 2; }
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
"$1" dump xmltree --file AndroidManifest.xml "$2" >"$d/factory"
"$1" dump xmltree --file AndroidManifest.xml "$3" >"$d/game"
python3 - "$d/factory" "$d/game" <<'PY'
import re
import sys

def parse(tree):
    rows, stack = [], []
    for line in tree.splitlines():
        item = re.match(r'^(\s*)E: (\S+)', line)
        attr = re.match(r'^(\s*)A: (?:http://schemas\.android\.com/apk/res/android:)?([\w]+)(?:\(0x[\da-f]+\))?=(?:"([^"]*)"|(\S+))', line)
        if item:
            indent = len(item[1])
            while stack and stack[-1][0] >= indent:
                stack.pop()
            node = (indent, item[2], {})
            rows.append((tuple(x[1] for x in stack) + (node[1],), node[2]))
            stack.append(node)
        elif attr and stack:
            values = stack[-1][2]
            if attr[2] in values:
                raise ValueError("Atributo duplicado: " + attr[2])
            values[attr[2]] = attr[3] if attr[3] is not None else attr[4]
    return rows

def validate(tree, game):
    rows = parse(tree)
    def pick(*path):
        return [props for key, props in rows if key == ("manifest",) + path]
    def one(*path):
        values = pick(*path)
        if len(values) != 1:
            raise ValueError("Se esperaba un elemento: " + "/".join(path))
        return values[0]
    def check(condition, message):
        if not condition:
            raise ValueError(message)
    pkg = one().get("package", "")
    check(bool(re.fullmatch(r"com\.gba2apk\.install\.g[\da-f]{16}", pkg)) if game
          else pkg == "com.gba2apk.factory", "Paquete inesperado")
    sdk = one("uses-sdk")
    check((sdk.get("minSdkVersion"), sdk.get("targetSdkVersion")) == ("26", "34"), "Contrato SDK cambió")
    permissions = [(x.get("name"), x.get("maxSdkVersion")) for x in pick("uses-permission")]
    allowed = {("android.permission." + name, maximum) for name, maximum in (
        ("INTERNET", None), ("ACCESS_NETWORK_STATE", None), ("CHANGE_WIFI_MULTICAST_STATE", None),
        ("BLUETOOTH", "30"), ("BLUETOOTH_CONNECT", None)
    )} if game else set()
    check(set(permissions) == allowed and len(permissions) == len(allowed), "Permisos Android cambiaron")
    check(not any(key[-1].startswith("uses-permission") and key[-1] != "uses-permission" for key, _ in rows),
          "Declaración de permiso fuera del contrato")
    activity = one("application", "activity")
    names = {"com.gba2apk.game.MainActivity"} if game else {".FactoryActivity", "com.gba2apk.factory.FactoryActivity"}
    check(activity.get("name") in names and activity.get("exported") == "true", "Actividad lanzadora inesperada")
    check(one("application").get("allowBackup") == "false", "Copia Android no autorizada")
    check(not any(key[-1] in {"provider", "receiver", "service", "activity-alias"} for key, _ in rows),
          "Componente Android fuera del contrato")
    check(one("application", "activity", "intent-filter", "action").get("name") == "android.intent.action.MAIN"
          and one("application", "activity", "intent-filter", "category").get("name") == "android.intent.category.LAUNCHER",
          "Intent lanzador inesperado")
    if game:
        feature = one("uses-feature")
        check((feature.get("name"), feature.get("required")) == ("android.hardware.bluetooth", "false"),
              "Bluetooth debe ser opcional")
    else:
        check(not pick("uses-feature"), "La fábrica no requiere características del enlace")

def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()

for is_game, path in enumerate(sys.argv[1:]):
    source = read(path)
    validate(source, bool(is_game))
    mutations = [
        source.replace("targetSdkVersion(0x01010270)=34", "targetSdkVersion(0x01010270)=35"),
        source.replace("allowBackup(0x01010280)=false", "allowBackup(0x01010280)=true"),
        source.replace("exported(0x01010010)=true", "exported(0x01010010)=false"),
    ]
    if is_game:
        mutations.extend([source.replace("android.permission.BLUETOOTH_CONNECT", "android.permission.BLUETOOTH_SCAN"),
                          source.replace("maxSdkVersion(0x01010271)=30", "maxSdkVersion(0x01010271)=34")])
    for broken in mutations:
        if broken == source:
            raise AssertionError("El control negativo no modificó el manifiesto")
        try:
            validate(broken, bool(is_game))
        except ValueError:
            continue
        raise AssertionError("Manifest Android inválido admitido")
print("PASS manifiestos APK: SDK, launcher, copia y permisos de enlace; negativos rechazados")
PY
