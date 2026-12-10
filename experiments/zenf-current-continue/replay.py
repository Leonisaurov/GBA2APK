#!/usr/bin/env python3
"""Replay the two ZenF SRAM holdouts without a runtime cartridge."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile

ROM = "5622c454b8a03714eab09895e15d8768cf1d9b03ae2821c41892c39ec4bc1932"
BOARD = "aef97f567c56f22bcaf3b4c78a09280bce3a61b3ffc6573fcd5444e9c40d3a75"
TOWER = "f1efffbd85cd91575ae7f9c6527f363b165570c6239cf1263f5a7d80e1860295"
CONTINUE = "35:40,36:0,40:1,41:0"
MOVE = ",80:10,81:0,90:10,91:0,110:80,111:0,120:80,121:0"
EXPECTED = {
    ("board", 70): "b2afac6c1d2d7ecaecd92611d6d62ff8aef8ebca3ed7be790992e90dac5f2312",
    ("cold", 70): "d2007e3f1437bb09d426a1d9d0831e9f918f6ef9c8a085959e5873b5b902f669",
    ("tower-hold", 70): "b6a5ed82793ce023fbcd1d63e7b09aef7b244e5de8c03a2fe73d9823bebe5419",
    ("tower-move", 70): "b6a5ed82793ce023fbcd1d63e7b09aef7b244e5de8c03a2fe73d9823bebe5419",
    ("tower-hold", 140): "f893b15b0f9460f1d60cdf137cfb8cd4de876dc1b98a0642d5acb5891207a4a8",
    ("tower-move", 140): "5ba271bde86f4c43757125d5074022f7e06e253334865e2c7baacb38c95ff3a6",
}


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(command, env):
    result = subprocess.run(command, env=env, capture_output=True, text=True, timeout=90)
    require(result.returncode == 0, f"Java failed: {result.stderr[-2000:]}")
    return result.stdout


def pixels(left, right):
    header = b"P6\n240 160\n255\n"
    for image in (left, right):
        require(image.startswith(header) and len(image) == len(header) + 240 * 160 * 3,
                "Unexpected PPM format")
    left, right = left[len(header):], right[len(header):]
    return [(i // 3 % 240, i // 720) for i in range(0, len(left), 3)
            if left[i:i+3] != right[i:i+3]]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--classpath", required=True, help="Already-built Program, runtime and Headless")
    parser.add_argument("--java", default="java", help="Path to full JDK Java executable")
    parser.add_argument("--board-sram", type=Path, required=True)
    parser.add_argument("--tower-sram", type=Path, required=True)
    args = parser.parse_args()
    require(args.board_sram.is_file() and sha(args.board_sram) == BOARD, "Wrong board SRAM fixture")
    require(args.tower_sram.is_file() and sha(args.tower_sram) == TOWER, "Wrong tower SRAM fixture")
    env = {k: v for k, v in os.environ.items() if not k.startswith("GBA2APK_")
           and k not in {"JDK_JAVA_OPTIONS", "JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS"}}
    base = [args.java, "-Xmx180m", "-XX:ActiveProcessorCount=1", "-cp", args.classpath]
    with tempfile.TemporaryDirectory(prefix="zenf-continue-") as directory:
        root = Path(directory)
        check = root / "Stamp.java"
        check.write_text(
            "class Stamp {public static void main(String[] a) throws Exception {"
            'Class<?> p=Class.forName("com.gba2apk.game.Program");'
            'System.out.println(p.getField("ROM_SHA256").get(null));'
            'System.out.println(p.getField("NO_CARTRIDGE").getBoolean(null));}}',
            encoding="utf-8")
        require(run(base + [str(check)], env).splitlines() == [ROM, "true"],
                "Classpath Program must stamp the expected ZenF SHA-256 and NO_CARTRIDGE=true")
        empty = root / "zero"
        empty.touch()
        captures = {}
        for name, frames, save, keys in (
            ("board", 100, args.board_sram, CONTINUE), ("cold", 100, None, CONTINUE),
            ("tower-hold", 140, args.tower_sram, CONTINUE),
            ("tower-move", 140, args.tower_sram, CONTINUE + MOVE),
        ):
            case = env | {"GBA2APK_REQUIRE_DETACHED": "1", "GBA2APK_KEYS": keys,
                          "GBA2APK_CAPTURE_DIR": str(root / name),
                          "GBA2APK_CAPTURE_FROM": "70", "GBA2APK_CAPTURE_INTERVAL": "70"}
            if save is not None:
                case["GBA2APK_LOAD_SAVE"] = str(save.resolve())
            output = run(base + ["com.gba2apk.game.Headless", str(empty), "--raw", str(frames)], case)
            require(f"GBA2APK_DETACHED_COMPLETE frames={frames}" in output.splitlines(),
                    f"{name}: no detached completion marker")
            for key, want in EXPECTED.items():
                if key[0] == name:
                    image = root / name / f"frame-{key[1]:04}.ppm"
                    require(sha(image) == want, f"{key}: historical capture mismatch")
                    captures[key] = image.read_bytes()
        require(len(pixels(captures["board", 70], captures["cold", 70])) == 37144,
                "Continue control did not distinguish board from menu")
        require(captures["tower-hold", 70] == captures["tower-move", 70], "Tower start mismatch")
        changed = pixels(captures["tower-hold", 140], captures["tower-move", 140])
        require(len(changed) == 76 and all(10 <= x <= 38 and 6 <= y <= 34 for x, y in changed),
                "Tower directions did not produce the expected local change")
        print("PASS: ZenF detached board Continue F70 and tower control F70/F140 (76 pixels).")


if __name__ == "__main__":
    main()
