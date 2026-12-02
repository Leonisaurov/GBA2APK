#!/usr/bin/env python3
"""Prove both pitches before/during/after a real timer-routing switch; compare semantics, not PCM scaling."""
import hashlib
import sys
from pathlib import Path

import numpy as np
from compare_psg_mgba import native

SHA256 = '1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f'
core, directory = map(Path, sys.argv[1:])
if hashlib.sha256(core.read_bytes()).hexdigest() != SHA256:
    raise SystemExit("expected the independently pinned libretro mGBA 0.10.5 reference")

def spectra(pcm, start, end):
    signal = np.asarray(pcm, dtype=np.float64)[start:end]
    if len(signal) != end-start:
        raise AssertionError("short PCM measurement window")
    return np.abs(np.fft.rfft((signal-signal.mean())*np.hanning(len(signal)), n=32768))

def require_tone(sp, hz, delta=3):
    # Must be strongest in its local neighborhood, not merely FFT leakage near target.
    k = hz-24+np.argmax(sp[hz-24:hz+25])
    if abs(k-hz)>delta or sp[k]<.06*max(sp):
        raise AssertionError(f"expected strong {hz} Hz, observed local peak {k} Hz")
    return int(k)

for mode in ('direct', 'psg'):
    rom = directory/(mode+'.gba')
    if native(core, rom, capture_pixels=1) != (8,):
        raise AssertionError('mGBA guest PC was not cartridge-mapped')
    ref, rate = native(core, rom, stereo=True)
    if rate != 32768:
        raise AssertionError(f"reference rate {rate}")
    ref = np.asarray(ref)
    if not np.array_equal(ref[:,0],ref[:,1]):
        raise AssertionError("fixture should route equally to both channels")
    java = np.fromfile(directory/(mode+'.pcm'), dtype='<i2')
    for engine, pcm in (('mGBA', ref[:,0]), ('JVM', java)):
        for phase, start, end, tones in (
            ('same-before', 1024, 2700, (512, 1024)),
            ('split', 4400, 6100, (512, 256)),
            ('same-after', 7600, 9200, (512, 1024) if mode=='direct' else (1024,)),
        ):
            expected = tones+((440,) if mode=='psg' else ())
            actual = [require_tone(spectra(pcm, start, end),hz) for hz in expected]
            print(f"PASS {mode:6} {engine:4} {phase}: {actual} Hz")
