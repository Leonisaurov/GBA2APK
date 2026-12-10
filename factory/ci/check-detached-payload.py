"""Check the detached APK layout and reject raw cartridge bytes in the synthetic smoke."""

import argparse
import hashlib
import json
import re
import tempfile
import zipfile
from pathlib import Path

ENTRY = re.compile(r"AndroidManifest.xml|classes(?:[2-9][0-9]*|1[0-9]+)?\.dex|assets/pcm-[0-9a-f]{8}-[01]\.wav")
MARKER = hashlib.sha512(b"GBA2APK detached smoke unused cartridge payload v1").digest()
CHUNK = 65536


def synthetic_marker(rom, manifest=None):
    if manifest is None:
        if len(rom) != 2048 or rom[0x700:0x740] != MARKER or rom.count(MARKER) != 1:
            raise ValueError("synthetic cartridge is missing its unique serialization canary")
        return MARKER
    keys = {"romLength", "inputSHA256", "markerOffset", "markerSHA256"}
    if not isinstance(manifest, dict) or set(manifest) != keys:
        raise ValueError("invalid synthetic canary manifest fields")
    length, offset = manifest["romLength"], manifest["markerOffset"]
    if (type(length) is not int or not 64 <= length <= CHUNK or len(rom) != length
            or type(offset) is not int or not 0 <= offset <= length - 64
            or hashlib.sha256(rom).hexdigest() != manifest["inputSHA256"]):
        raise ValueError("synthetic canary manifest does not describe this input")
    marker = rom[offset:offset + 64]
    if hashlib.sha256(marker).hexdigest() != manifest["markerSHA256"] or rom.count(marker) != 1:
        raise ValueError("synthetic cartridge is missing its unique serialization canary")
    return marker


def contains_marker(stream, marker):
    tail = b""
    while chunk := stream.read(CHUNK):
        data = tail + chunk
        if marker in data:
            return True
        tail = data[-(len(marker) - 1):]
    return False


def check(apk, rom=None, manifest=None):
    marker = synthetic_marker(rom, manifest) if rom is not None else None
    # Both views must inspect the same file contents. ZIP decoding alone
    # ignores archive metadata and trailing data outside entry payloads.
    with Path(apk).open("rb") as source:
        with zipfile.ZipFile(source) as z:
            names = z.namelist()
            if len(set(names)) != len(names) or not all(ENTRY.fullmatch(n) for n in names):
                raise ValueError("unexpected or duplicate entry in detached APK")
            if not {"AndroidManifest.xml", "classes.dex"} <= set(names):
                raise ValueError("detached APK is missing its manifest or main DEX")
            if marker is not None:
                for entry in z.infolist():
                    with z.open(entry) as stream:
                        if contains_marker(stream, marker):
                            raise ValueError("raw synthetic cartridge canary in APK payload")
        if marker is not None:
            source.seek(0)
            if contains_marker(source, marker):
                raise ValueError("raw synthetic cartridge canary in APK container")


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
        with zipfile.ZipFile(apk, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("AndroidManifest.xml", b"")
            z.writestr("classes.dex", MARKER[:31])
            z.writestr("classes2.dex", MARKER[31:])
        check(apk, rom)  # Separate decompressed entries are separate streams.
        size = apk.stat().st_size
        for comment, leak in ((rom, True),
                              (b"x" * (CHUNK - 31 - size) + MARKER, True),
                              (MARKER[:-1] + bytes([MARKER[-1] ^ 1]), False)):
            with zipfile.ZipFile(apk, "a") as z:
                z.comment = comment
            check(apk)  # Without the canary input, this checks only layout.
            try:
                check(apk, rom)
            except ValueError as e:
                if not leak or "canary in APK container" not in str(e):
                    raise
            else:
                if leak:
                    raise RuntimeError("did not detect raw container canary")
        marker = hashlib.sha512(b"independent relocated synthetic fixture").digest()
        custom = b"A" * 257 + marker + b"B" * 333
        manifest = {"romLength": len(custom), "inputSHA256": hashlib.sha256(custom).hexdigest(),
                    "markerOffset": 257, "markerSHA256": hashlib.sha256(marker).hexdigest()}
        for payload, leak in ((b"ordinary data", False), (custom, True),
                              (b"x" * (CHUNK - 31) + marker, True)):
            with zipfile.ZipFile(apk, "w", zipfile.ZIP_DEFLATED) as z:
                z.writestr("AndroidManifest.xml", b"")
                z.writestr("classes.dex", b"demo")
                z.writestr("assets/pcm-08000200-0.wav", payload)
            try:
                check(apk, custom, manifest)
            except ValueError as e:
                if not leak or "canary in APK" not in str(e):
                    raise
            else:
                if leak:
                    raise RuntimeError("did not detect compressed asset fixture leak")
        for wrong in (dict(manifest, markerOffset=256), dict(manifest, inputSHA256="0"*64),
                      dict(manifest, romLength=True), dict(manifest, source="unknown")):
            try:
                synthetic_marker(custom, wrong)
            except ValueError:
                pass
            else:
                raise RuntimeError("invalid synthetic manifest accepted")
    print("Detached payload: clean controls, cross-chunk raw leaks, and manifest negatives passed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path, nargs="?")
    parser.add_argument("rom", type=Path, nargs="?")
    fixtures = parser.add_mutually_exclusive_group()
    fixtures.add_argument("--synthetic", action="store_true")
    fixtures.add_argument("--synthetic-manifest", type=Path)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    synthetic = args.synthetic or args.synthetic_manifest is not None
    if args.apk is None or (synthetic and args.rom is None):
        parser.error("APK required; --synthetic also requires the generated test cartridge")
    try:
        manifest = json.loads(args.synthetic_manifest.read_text()) if args.synthetic_manifest else None
        if args.synthetic_manifest and manifest is None:
            raise ValueError("synthetic manifest must be an object")
        check(args.apk, args.rom.read_bytes() if synthetic else None, manifest)
    except (ValueError, OSError, zipfile.BadZipFile) as e:
        parser.exit(1, f"Detached payload check failed: {e}\n")
    if synthetic:
        print("Detached APK: no raw synthetic cartridge canary in container or decompressed entries")


if __name__ == "__main__":
    main()
