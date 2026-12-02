"""Check the detached APK layout and reject raw cartridge bytes in the synthetic smoke."""

import argparse
import hashlib
import re
import tempfile
import zipfile
from pathlib import Path

ENTRY = re.compile(r"AndroidManifest.xml|classes(?:[2-9][0-9]*|1[0-9]+)?\.dex|assets/pcm-[0-9a-f]{8}-[01]\.wav")
MARKER = hashlib.sha512(b"GBA2APK detached smoke unused cartridge payload v1").digest()
CHUNK = 65536


def check(apk, rom=None):
    if rom is not None and (len(rom) != 2048 or rom[0x700:0x740] != MARKER
                            or rom.count(MARKER) != 1):
        raise ValueError("synthetic cartridge is missing its unique serialization canary")
    with zipfile.ZipFile(apk) as z:
        names = z.namelist()
        if len(set(names)) != len(names) or not all(ENTRY.fullmatch(n) for n in names):
            raise ValueError("unexpected or duplicate entry in detached APK")
        if not {"AndroidManifest.xml", "classes.dex"} <= set(names):
            raise ValueError("detached APK is missing its manifest or main DEX")
        if rom is not None:
            for entry in z.infolist():
                with z.open(entry) as stream:
                    tail = b""
                    while chunk := stream.read(CHUNK):
                        data = tail + chunk
                        if MARKER in data:
                            raise ValueError("raw synthetic cartridge canary in APK payload")
                        tail = data[-(len(MARKER) - 1):]


def self_test():
    rom = b"\0" * 0x700 + MARKER + b"\0" * 0xc0
    with tempfile.TemporaryDirectory() as tmp:
        apk = Path(tmp) / "test.apk"
        for payload, leak in ((b"demo", False), (rom, True),
                              (b"x" * (CHUNK - 31) + MARKER, True)):
            with zipfile.ZipFile(apk, "w", zipfile.ZIP_DEFLATED) as z:
                z.writestr("AndroidManifest.xml", b"")
                z.writestr("classes.dex", b"demo")
                z.writestr("classes2.dex", payload)
            try:
                check(apk, rom)
            except ValueError as e:
                if not leak or "canary in APK" not in str(e):
                    raise
            else:
                if leak:
                    raise RuntimeError("did not detect compressed DEX fixture leak")
    print("Detached payload: clean control and two raw leak variants passed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path, nargs="?")
    parser.add_argument("rom", type=Path, nargs="?")
    parser.add_argument("--synthetic", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    if args.apk is None or (args.synthetic and args.rom is None):
        parser.error("APK required; --synthetic also requires the generated test cartridge")
    try:
        check(args.apk, args.rom.read_bytes() if args.synthetic else None)
    except (ValueError, OSError, zipfile.BadZipFile) as e:
        parser.exit(1, f"Detached payload check failed: {e}\n")
    if args.synthetic:
        print("Detached APK: no raw synthetic cartridge canary in decompressed entries")


if __name__ == "__main__":
    main()
