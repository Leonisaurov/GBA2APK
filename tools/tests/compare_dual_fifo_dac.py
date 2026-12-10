#!/usr/bin/env python3
"""Prove both pitches before/during/after a real timer-routing switch; compare semantics, not PCM scaling."""
import hashlib
import sys
from pathlib import Path

import numpy as np
from compare_psg_mgba import native

SHA256 = '1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f'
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

def require_absent(sp, absent, wanted, max_ratio=.05):
    """Reject induced tones, not low-level leakage or phase/scale differences."""
    def peak(hz):
        return float(max(sp[hz-3:hz+4]))
    ratio = peak(absent) / min(map(peak, wanted))
    if ratio > max_ratio:
        raise AssertionError(f"unexpected {absent} Hz: {ratio:.1%} of weakest expected peak")


def contract():
    t = np.arange(2500) / 32768
    def wave(*tones):
        return sum(np.sin(2*np.pi*hz*t) for hz in tones)
    for wanted, absent in (((512, 1024), 256), ((512, 256), 1024)):
        clean = spectra(wave(*wanted), 200, 1900)
        mixed = spectra(wave(*wanted, absent), 200, 1900)
        assert tuple(require_tone(mixed, hz) for hz in wanted) == wanted
        require_absent(clean, absent, wanted)
        try:
            require_absent(mixed, absent, wanted)
        except AssertionError as exc:
            if f"unexpected {absent} Hz" not in str(exc):
                raise
        else:
            raise AssertionError("the clean-transition contract accepted a leaking tone")
    print("PASS dual FIFO tone exclusion accepts clean and rejects equally loud contamination")


def compare(core, directory):
    if hashlib.sha256(core.read_bytes()).hexdigest() != SHA256:
        raise SystemExit("expected the independently pinned libretro mGBA 0.10.5 reference")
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
                sp = spectra(pcm, start, end)
                actual = [require_tone(sp, hz) for hz in expected]
                # The reference retains a residual in the last interval. Only
                # the first two intervals support claims of tone exclusion.
                excluded = {"same-before": 256, "split": 1024}.get(phase)
                if excluded is not None:
                    require_absent(sp, excluded, expected)
                print(f"PASS {mode:6} {engine:4} {phase}: {actual} Hz"
                      + ("" if excluded is None else f" (excludes {excluded} Hz >5%)"))


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        contract()
    elif len(sys.argv) == 3:
        compare(*map(Path, sys.argv[1:]))
    else:
        raise SystemExit("usage: compare_dual_fifo_dac.py CORE DIR | --self-test")
