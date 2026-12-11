#!/usr/bin/env python3
"""Scope the optional Bluetooth feature to generated production Players."""
import argparse
from pathlib import Path
import io
import re
import subprocess
import zipfile
import xml.etree.ElementTree as ET

ANDROID = '{http://schemas.android.com/apk/res/android}'
CONNECT = 'android.permission.BLUETOOTH_CONNECT'
FEATURE = 'android.hardware.bluetooth'
OPT_IN = 'app.gbamaker.LINK_BLUETOOTH_EXPERIMENTAL'
LAB = (b'LAB_CLASSIC', b'PLAYER_CLASSIC_', b'MakerClassicPlayer', b'ci-invite-',
       b'fixtureEligible', b'ClassicProbe;', b'LinkFixtureApk;', b'PlayerCaptionFixture;')


def require(check, message):
    if not check:
        raise SystemExit(message)


def versions(maker, player):
    require(maker == player, 'Maker/Player version mismatch')
    expected = {'0.1.32': '33', '0.1.33': '34', '0.1.34': '35'}.get(maker[1])
    if expected is not None:
        require(maker[0] == expected, f'{maker[1]} must have versionCode {expected}')


def source():
    manifests = []
    for part in ('maker', 'player'):
        root = Path(__file__).resolve().parent.parent / part / 'src/main'
        manifest = ET.parse(root / 'AndroidManifest.xml').getroot()
        app = manifest.find('application')
        manifests.append((manifest.get(ANDROID+'versionCode'), manifest.get(ANDROID+'versionName')))
        permissions = [e.get(ANDROID+'name') for e in manifest.findall('uses-permission')]
        metadata = [e.get(ANDROID+'value') for e in app.findall('meta-data')
                    if e.get(ANDROID+'name') == OPT_IN]
        features = [e.get(ANDROID+'required') for e in manifest.findall('uses-feature')
                    if e.get(ANDROID+'name') == FEATURE]
        require(app.get(ANDROID+'debuggable', 'false') == 'false' and
                manifest.find('instrumentation') is None, 'Debug/instrumented production manifest')
        if part == 'player':
            require([p for p in permissions if 'BLUETOOTH' in p] == [CONNECT]
                    and metadata == ['true'] and features == ['false'],
                    'Player needs CONNECT only and optional Bluetooth hardware')
        else:
            require(not metadata and not features and not any('BLUETOOTH' in p for p in permissions),
                    'Bluetooth permission, metadata, or hardware in Maker')
        for file in root.rglob('*.java'):
            require(not any(token in file.read_bytes() for token in LAB),
                    f'Laboratory seam in production source: {file.name}')
    versions(*manifests)


def dump(aapt2, *args):
    return subprocess.check_output([aapt2, 'dump', *args], text=True)


def badging(aapt2, file, part):
    details = dump(aapt2, 'badging', str(file))
    match = re.search(r"(?m)^package: name='[^']+' versionCode='(\d+)' versionName='([^']+)'", details)
    require(match is not None, f'No {part} version in APK')
    permissions = re.findall(r"(?m)^uses-permission(?:-sdk-\d+)?: name='([^']+)'", details)
    xmltree = dump(aapt2, 'xmltree', str(file), '--file', 'AndroidManifest.xml')
    require(not any(token in xmltree.encode() for token in LAB), f'Laboratory manifest in {part}')
    require(not re.search(r'(?m)^\s*E: instrumentation\b|android:debuggable.*(?:0xffffffff|\btrue\b)', xmltree),
            f'Debug/instrumented {part} APK')
    if part == 'player':
        flags = re.findall(r'(?m)^\s*A: .*:name\([^)]*\)="'+re.escape(OPT_IN)+
                           r'".*\n\s*A: .*:value\([^)]*\)=([^\s]+)', xmltree)
        require([p for p in permissions if 'BLUETOOTH' in p] == [CONNECT] and
                f"uses-feature-not-required: name='{FEATURE}'" in details and flags == ['true'],
                'APK Player needs CONNECT only and optional Bluetooth hardware')
    else:
        require(not any('BLUETOOTH' in p for p in permissions) and
                FEATURE not in xmltree and OPT_IN not in xmltree, 'Bluetooth declaration in Maker APK')
    return match.groups()


def archive(parts):
    for name, apk in parts:
        has_link = False
        for entry in apk.namelist():
            require(not any(token.lower() in entry.lower().encode() for token in LAB),
                    f'Laboratory entry in {name}')
            if re.fullmatch(r'classes(?:\d+)?\.dex', entry):
                data = apk.read(entry)
                require(not any(token in data for token in LAB), f'Laboratory DEX seam in {name}')
                has_link |= b'/ClassicLinkPanel;' in data
        require(has_link == (name == 'Player'), f'Bluetooth code leaked or missing in {name}')


def packed(aapt2, maker_path, player_path):
    versions(badging(aapt2, maker_path, 'maker'), badging(aapt2, player_path, 'player'))
    with zipfile.ZipFile(maker_path) as maker:
        payload = maker.read('assets/player.apk')
        require(payload == player_path.read_bytes(), 'Inspected APK differs from the embedded Player')
        with zipfile.ZipFile(io.BytesIO(payload)) as player:
            require({'lib/x86_64/libmain.so', 'lib/arm64-v8a/libmain.so'} <= set(player.namelist()),
                    'Both Player ABIs required')
            archive((('Maker', maker), ('Player', player)))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--apk', nargs=3, metavar=('AAPT2', 'MAKER', 'PLAYER'))
    args = parser.parse_args()
    if args.apk:
        aapt2, maker, player = args.apk
        packed(aapt2, Path(maker), Path(player))
    else:
        source()
    print('PASS production Bluetooth scope and laboratory exclusion')
