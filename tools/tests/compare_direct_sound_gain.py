#!/usr/bin/env python3
"""Detached Java Direct Sound gain/routing test with optional stereo mGBA oracle.

Java is mono. Stereo isolation is checked on the reference; the Java
contract is an equally weighted, non-doubling mono fold. Do not compare
absolute levels across the two backends (DAC scaling and resamplers differ).
"""
import ctypes as C
from pathlib import Path
import struct
import sys


CASES = ("a-left-full", "a-right-full", "a-both-full", "a-both-half",
         "b-left-full", "b-right-full", "b-both-full", "b-both-half",
         "ab-left-right", "ab-both-full", "ab-both-half-a", "mute")


def native(core, rom):
    class Game(C.Structure):
        _fields_ = [("path", C.c_char_p), ("data", C.c_void_p),
                    ("size", C.c_size_t), ("meta", C.c_char_p)]

    class Geometry(C.Structure):
        _fields_ = [(x, C.c_uint) for x in ("base_width", "base_height", "max_width", "max_height")] + [
            ("aspect_ratio", C.c_float)]

    class AvInfo(C.Structure):
        _fields_ = [("geometry", Geometry), ("fps", C.c_double), ("sample_rate", C.c_double)]

    lib = C.CDLL(str(core.resolve()))
    left, right = [], []

    def env(command, data):
        return command == 10 and C.cast(data, C.POINTER(C.c_int))[0] in (0, 1, 2)

    def sample(l, r):
        left.append(l)
        right.append(r)

    def batch(data, frames):
        left.extend(data[i * 2] for i in range(frames))
        right.extend(data[i * 2 + 1] for i in range(frames))
        return frames

    callbacks = (
        ("environment", C.CFUNCTYPE(C.c_bool, C.c_uint, C.c_void_p)(env)),
        ("video_refresh", C.CFUNCTYPE(None, C.c_void_p, C.c_uint, C.c_uint, C.c_size_t)(lambda *a: None)),
        ("audio_sample", C.CFUNCTYPE(None, C.c_int16, C.c_int16)(sample)),
        ("audio_sample_batch", C.CFUNCTYPE(C.c_size_t, C.POINTER(C.c_int16), C.c_size_t)(batch)),
        ("input_poll", C.CFUNCTYPE(None)(lambda: None)),
        ("input_state", C.CFUNCTYPE(C.c_int16, *[C.c_uint] * 4)(lambda *a: 0)),
    )
    for name, cb in callbacks:
        fn = getattr(lib, "retro_set_" + name)
        fn.argtypes, fn.restype = [type(cb)], None
        fn(cb)
    data = rom.read_bytes()
    buf = C.create_string_buffer(data)
    game = Game(str(rom).encode(), C.addressof(buf), len(data), None)
    lib.retro_load_game.argtypes, lib.retro_load_game.restype = [C.POINTER(Game)], C.c_bool
    lib.retro_get_system_av_info.argtypes = [C.POINTER(AvInfo)]
    lib.retro_init()
    loaded = False
    try:
        loaded = lib.retro_load_game(C.byref(game))
        if not loaded:
            raise ValueError(f"mGBA no pudo cargar {rom.name}")
        info = AvInfo()
        lib.retro_get_system_av_info(C.byref(info))
        for _ in range(18):
            lib.retro_run()
        return left, right, info.sample_rate
    finally:
        if loaded:
            lib.retro_unload_game()
        lib.retro_deinit()


def measure(samples, rate, allow_empty=False):
    """Robust amplitude and 1024-Hz phase-shape checks, ignoring startup."""
    if not samples and allow_empty:
        return 0, 0
    if rate <= 0 or len(samples) < rate * .20:
        raise ValueError(f"PCM demasiado corto: {len(samples)} muestras a {rate:g} Hz")
    values = samples[round(rate * .08):round(rate * .20)]
    if max(map(abs, values)) >= 32767 or min(values) == -32768:
        raise ValueError("PCM saturado")
    order = sorted(values)
    q10, q90 = order[len(order)//10], order[len(order)*9//10]
    amplitude = (q90 - q10) / 2
    if amplitude < 16:
        return amplitude, 0
    threshold = (q10 + q90) / 2
    edges = [i for i in range(1, len(values)) if values[i - 1] <= threshold < values[i]]
    frequency = rate * (len(edges) - 1) / (edges[-1] - edges[0]) if len(edges) > 1 else 0
    return amplitude, frequency


def compare(reference_label, series, errors, native_stereo=False):
    def close(label, lhs, rhs, tolerance=.035):
        if rhs <= 16 or abs(lhs / rhs - 1) > tolerance:
            errors.append(f"{reference_label} {label}: {lhs:.2f}, esperado {rhs:.2f}")

    amplitude = {}
    for name in CASES:
        source, rate = series[name]
        amplitude[name], hz = measure(source, rate, allow_empty=not native_stereo and name == "mute")
        if name == "mute":
            if any(abs(v) > 8 for v in source):
                errors.append(f"{reference_label} mute: captura no silenciosa")
        elif abs(hz - 1024) > 6:
            errors.append(f"{reference_label} {name}: {hz:.1f} Hz, esperado 1024 Hz")

    a, b = amplitude["a-both-full"], amplitude["b-both-full"]
    if a <= 16 or b <= 16:
        errors.append(f"{reference_label}: portadora A/B ausente")
        return
    for channel, full in (("a", a), ("b", b)):
        for side in ("left", "right"):
            close(f"{channel}-{side}: mezcla mono", amplitude[f"{channel}-{side}-full"], full / 2)
        half = amplitude[f"{channel}-both-half"]
        close(f"{channel}: ganancia 50%", half, full / 2)
        print(f"{reference_label} {channel}: 50%/100% = {half / full:.5f}")
    close("B tiene doble amplitud que A", b, 2 * a)
    close("A+B en ambas salidas", amplitude["ab-both-full"], a + b)
    close("A a 50% y B a 100%", amplitude["ab-both-half-a"], a / 2 + b)
    close("A izquierda + B derecha", amplitude["ab-left-right"], (a + b) / 2)


def main(root, core=None):
    errors = []
    for mode, host_rate in (("timer", 4096), ("mixed", 32768)):
        jvm, oracle = {}, {}
        for name in CASES:
            stem = root / f"{mode}-{name}"
            jvm[name] = ([v for v, in struct.iter_unpack("<h", stem.with_suffix(".pcm").read_bytes())], host_rate)
            if not core:
                continue
            left, right, rate = native(core, stem.with_suffix(".gba"))
            oracle[name] = ([(l+r)/2 for l, r in zip(left, right)], rate)
            if name.startswith(("a-", "b-")) and ("-left-" in name or "-right-" in name):
                active, silent = (left, right) if "-left-" in name else (right, left)
                amp_on, _ = measure(active, rate)
                if any(abs(x) > max(8, amp_on * .015) for x in silent[round(rate * .08):]):
                    errors.append(f"mGBA/{mode} {name}: fuga al lado que no se seleccionó")
            if name == "ab-left-right":
                reduction = measure(left, rate)[0] / max(1, measure(right, rate)[0])
                if abs(reduction - .5) > .035:
                    errors.append(f"mGBA/{mode} {name}: se esperaba A en L y B en R; L/R={reduction:.3f}")
        compare(f"JVM/{mode}", jvm, errors)
        if core:
            compare(f"mGBA/{mode}", oracle, errors, native_stereo=True)
    if errors:
        raise SystemExit("\n".join(errors))
    print("PASS ganancia y enrutamiento Direct Sound" + (" contra mGBA estéreo" if core else " (JVM; sin mGBA)"))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None)
