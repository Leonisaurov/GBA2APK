#!/usr/bin/env python3
"""Run opt-in NanoBoyAdvance PPU regressions against their authored references."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import signal
import subprocess
import tempfile

from PIL import Image

SOURCE = "https://github.com/nba-emu/hw-test/tree/407514de4f11364ddde42ed6b7eb07e7e04e435d/ppu"
ROOT = Path(__file__).resolve().parent.parent
ROM_HASHES = {
    "bgx": "4c27a5091974980b73128bbe5ba86c99ab6779b649352e5973363e0b17dcf304",
    "sprite-hmosaic": "792fe1398ffa6f94c9096559d9f5babad2d5a3fdb48babc42ffd634966d6d28f",
}
BGX_REFERENCE = "33faa6b7b7e8694a61aba750876e103283a40444"
W, H, FRAMES = 240, 160, 12


def snapshot_cases(bgx, mosaic):
    # Keep the existing validated mosaic quantizer without duplicating it.
    read_mosaic = runpy.run_path(str(ROOT / "tools/check-sprite-mosaic-frame.py"))["read_reference"]
    expected = {}
    if bgx is not None:
        blob = bgx.read_bytes()
        git_blob = f"blob {len(blob)}\0".encode() + blob
        if hashlib.sha1(git_blob).hexdigest() != BGX_REFERENCE:
            raise ValueError("BGX: use the authored expected.png from the pinned revision")
        with Image.open(bgx) as source:
            if source.size != (1083, 724):
                raise ValueError("BGX: unexpected reference dimensions")
            ref = source.convert("RGB")
        # The viewport starts at (1, 2), scaled by 4.5. Sample pixel
        # centers, not the application's borders or scale rounding.
        # The source initializes white and BGR555 0x0668; the
        # screenshot changes their RGB values through color correction.
        colors = {(67, 98, 39): (8, 19, 1), (237, 237, 237): (31, 31, 31)}
        expected["bgx"] = [
            tuple((c << 3) | (c >> 2) for c in colors[ref.getpixel((
                1 + (4*x+2)*9//8, 2 + (4*y+2)*9//8
            ))])
            for y in range(H) for x in range(W)
        ]
    if mosaic is not None:
        expected["sprite-hmosaic"] = read_mosaic(mosaic)
    return expected


def compare(frame, expected):
    with Image.open(frame) as source:
        if source.format != "PPM" or source.size != (W, H):
            raise ValueError("expected a 240x160 PPM")
        pixels = source.convert("RGB").tobytes()
        actual = zip(pixels[0::3], pixels[1::3], pixels[2::3])
    if len(expected) != W*H:
        raise ValueError("expected one reference RGB tuple per pixel")
    different = [(i, a, b) for i, (a, b) in enumerate(zip(actual, expected)) if a != b]
    result = {"verdict": "mismatch" if different else "verified",
              "pixels": W*H, "mismatches": len(different)}
    if different:
        i, rgb, reference = different[0]
        result["firstMismatch"] = dict(x=i % W, y=i // W,
                                       expected=reference, actual=rgb)
    return result


def run_probe(command, env, limit):
    # Killing only the shell permits a JVM/compiler descendant to keep
    # working while the next corpus case starts. Isolate this guest process
    # group so the deadline applies to its children as well.
    with subprocess.Popen(command, env=env, start_new_session=True) as process:
        try:
            return process.wait(timeout=limit), False
        except subprocess.TimeoutExpired:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            return process.wait(), True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rom_directory", type=Path)
    parser.add_argument("--bgx-reference", type=Path)
    parser.add_argument("--mosaic-reference", type=Path)
    args = parser.parse_args()
    if not (args.bgx_reference or args.mosaic_reference):
        parser.error("provide at least one authored reference")
    expected = snapshot_cases(args.bgx_reference, args.mosaic_reference)
    roms = {name: (args.rom_directory / f"{name}.gba").resolve() for name in expected}
    for name, rom in roms.items():
        if hashlib.sha256(rom.read_bytes()).hexdigest() != ROM_HASHES[name]:
            parser.error(f"unexpected ROM hash: {name}")
    # Do not inherit interactive input, checkpoint, tracing or save flags.
    env = {key: value for key, value in os.environ.items() if not key.startswith("GBA2APK_")}
    env["RECOMP_BLOCKS"] = "9000"
    results = {}
    with tempfile.TemporaryDirectory(prefix="gba2apk-external-graphics-") as temp:
        for name, rom in roms.items():
            out = Path(temp) / name
            env["GBA2APK_EXPECT_ROM_SHA256"] = ROM_HASHES[name]
            code, timeout = run_probe(["bash", str(ROOT / "java/probe-detached.sh"),
                                       str(rom), str(out), str(FRAMES)], env, 120)
            transcript = out / "run.log"
            frames = [int(n) for n in re.findall(r"^FRAME (\d+)\b",
                      transcript.read_text(errors="replace"), re.M)] if transcript.is_file() else []
            count = dict(completeFrames=len(frames))
            cartridge = out / "runtime-empty"
            detached = cartridge.is_file() and cartridge.stat().st_size == 0
            if timeout:
                results[name] = dict(verdict="blocked", stage="timeout", **count)
            elif code or not detached or frames != list(range(1, FRAMES + 1)):
                results[name] = dict(verdict="blocked", stage="execution", **count)
            else:
                # A bad artifact is not a measured pixel mismatch. Keep
                # untrustworthy reference/configuration errors fatal.
                reference = expected[name]
                if len(reference) != W*H:
                    raise ValueError("expected one reference RGB tuple per pixel")
                try:
                    results[name] = dict(**compare(out / "last.ppm", reference), **count)
                except (OSError, ValueError):
                    results[name] = dict(verdict="blocked", stage="artifact", **count)
    print(json.dumps({"source": SOURCE, "profile": "empty", "cartridgeAtRuntime": False,
                      "results": results}, indent=2))
    return int(any(row["verdict"] != "verified" for row in results.values()))


if __name__ == "__main__":
    raise SystemExit(main())
