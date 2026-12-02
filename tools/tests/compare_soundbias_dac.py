#!/usr/bin/env python3
"""Bounded SOUNDBIAS frontend diagnostic, not an assertion of hardware ADC/PWM equivalence."""
import hashlib
import sys
from pathlib import Path

import numpy as np
from compare_psg_mgba import native

core, directory = map(Path, sys.argv[1:])
if hashlib.sha256(core.read_bytes()).hexdigest() != "1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f":
    raise SystemExit("expected independently pinned libretro mGBA 0.10.5")
for level in (1, 3, 32):
    hashes = {"mGBA frontend": set(), "JVM frontend": set()}
    for mode in range(4):
        base = directory / f"m{mode}-q{level}"
        rom = base.with_suffix(".gba")
        if native(core, rom, capture_pixels=1) != (8,):
            raise AssertionError("mGBA guest PC was not cartridge-mapped")
        ref, rate = native(core, rom, stereo=True)
        if rate != 32768:
            raise AssertionError("libretro reference frontend rate changed")
        ref = np.asarray(ref, dtype="<i2")
        if not np.array_equal(ref[:, 0], ref[:, 1]):
            raise AssertionError("fixture routes equally to both channels")
        for name, data in (("mGBA frontend", ref[:, 0]), ("JVM frontend", np.fromfile(base.with_suffix(".pcm"), "<i2"))):
            window = data[2048:8192].astype(float)
            if len(window) != 6144:
                raise AssertionError("truncated PCM")
            peak = int(np.argmax(abs(np.fft.rfft((window-window.mean())*np.hanning(len(window)), n=32768))[1:])+1)
            if peak != 512:
                raise AssertionError(f"{name} level {level} mode {mode}: frequency {peak}")
            digest = hashlib.sha256(data.tobytes()).hexdigest()
            hashes[name].add(digest)
            print(f"{name} level=±{level:2}, mode={mode}: {len(data)} PCM, peak={peak}Hz, p-p={np.ptp(data[1024:7000])}, SHA={digest[:12]}")
    # Report known limitations without failing a future improvement in the JVM.
    print("Mode-sensitive PCM digests:", {name: len(values) for name, values in hashes.items()})
