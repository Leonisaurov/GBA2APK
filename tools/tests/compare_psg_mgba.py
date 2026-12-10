#!/usr/bin/env python3
"""Compare steady square tones against the independent libretro mGBA core."""
import ctypes as c
from pathlib import Path
import statistics
import struct
import sys


def pitch(samples, rate):
    steady = samples[round(rate * 0.03):]
    span = max(steady) - min(steady)
    if span < 64:
        raise ValueError("tono silencioso")
    threshold = (max(steady) + min(steady)) / 2
    edges = [i for i in range(1, len(steady)) if steady[i-1] <= threshold < steady[i]]
    if len(edges) < 20:
        raise ValueError("demasiadas pocas transiciones")
    frequency = rate * (len(edges) - 1) / (edges[-1] - edges[0])
    return frequency, sum(s > threshold for s in steady) / len(steady)


def decay(samples, rate):
    sample = lambda x: samples[round(rate*x):round(rate*(x+0.02))]
    energy = lambda block: statistics.pstdev(block)
    before, after = energy(sample(0.02)), energy(sample(0.16))
    if before < 20 or after >= before * 0.8:
        raise ValueError(f"envolvente no decae: {before:.1f} → {after:.1f}")


def sweep(samples, rate):
    def pitch_window(begin, end):
        values = samples[round(rate*begin):round(rate*end)]
        threshold = (max(values)+min(values))/2
        edges = [i for i in range(1,len(values)) if values[i-1] <= threshold < values[i]]
        if len(edges) < 3:
            raise ValueError("barrido silencioso o demasiado corto")
        return rate * (len(edges)-1)/(edges[-1]-edges[0])
    early, late = pitch_window(.009,.031), pitch_window(.126,.155)
    if late < early*1.2:
        raise ValueError(f"el barrido no sube: {early:.1f} → {late:.1f}")
    return early, late


def noise_pattern(samples, rate, short):
    signal = samples[round(rate*.020):round(rate*.205)]
    spread = max(signal)-min(signal)
    if spread < 64:
        raise ValueError("ruido silencioso")
    threshold = (max(signal)+min(signal))/2
    bits = [x>threshold for x in signal]
    edges = sum(a!=b for a,b in zip(bits,bits[1:]))/(len(bits)-1)
    lag = round(rate*127/16384)
    match = sum(a==b for a,b in zip(bits,bits[lag:]))/(len(bits)-lag)
    if not .15 < edges < .34 or (short and match < .9) or (not short and match > .72):
        raise ValueError(f"ruido inesperado: transiciones {edges:.3f}, repetición {match:.3f}")
    return edges, match


def native(core_path, rom_path, capture_pixels=0, *, stereo=False):
    lib = c.CDLL(str(core_path.resolve()))
    env_type = c.CFUNCTYPE(c.c_bool, c.c_uint, c.c_void_p)
    vid_type = c.CFUNCTYPE(None, c.c_void_p, c.c_uint, c.c_uint, c.c_size_t)
    aud_type = c.CFUNCTYPE(None, c.c_int16, c.c_int16)
    batch_type = c.CFUNCTYPE(c.c_size_t, c.POINTER(c.c_int16), c.c_size_t)
    poll_type = c.CFUNCTYPE(None)
    state_type = c.CFUNCTYPE(c.c_int16, c.c_uint, c.c_uint, c.c_uint, c.c_uint)

    samples = []
    fmt, pixel_result = 0, None
    def env(command, data):
        nonlocal fmt
        if command == 10:
            fmt=c.cast(data,c.POINTER(c.c_int))[0]
            return fmt in (0,1,2)
        return False

    def video(data,w,h,pitch):
        nonlocal pixel_result
        if not capture_pixels or not data or w<capture_pixels or h<1:
            return
        size=4 if fmt==1 else 2
        raw=c.string_at(data,capture_pixels*size)
        pixels=[]
        for i in range(0,len(raw),size):
            val=int.from_bytes(raw[i:i+size],sys.byteorder)
            if fmt==1:
                r,g,b=(val>>19)&31,(val>>11)&31,(val>>3)&31
            elif fmt==2:
                r,g,b=(val>>11)&31,(val>>6)&31,val&31
            else:
                r,g,b=(val>>10)&31,(val>>5)&31,val&31
            pixels.append(r|(g<<5)|(b<<10))
        pixel_result=tuple(pixels)

    def audio(left, right):
        samples.append((left, right) if stereo else left)
    def batch(data, size):
        samples.extend((data[i*2], data[i*2+1]) if stereo else data[i*2] for i in range(size))
        return size

    callbacks = {
        "environment": env_type(env),
        "video_refresh": vid_type(video),
        "audio_sample": aud_type(audio),
        "audio_sample_batch": batch_type(batch),
        "input_poll": poll_type(lambda: None),
        "input_state": state_type(lambda *unused: 0),
    }
    for name, func in callbacks.items():
        entry = getattr(lib, "retro_set_" + name)
        entry.argtypes = [type(func)]
        entry(func)
    class Game(c.Structure):
        _fields_ = [("path", c.c_char_p), ("data", c.c_void_p), ("size", c.c_size_t), ("meta", c.c_char_p)]
    class Geometry(c.Structure):
        _fields_ = [("base_width",c.c_uint),("base_height",c.c_uint),("max_width",c.c_uint),
                    ("max_height",c.c_uint),("aspect_ratio",c.c_float)]
    class Timing(c.Structure):
        _fields_ = [("fps",c.c_double),("sample_rate",c.c_double)]
    class AV(c.Structure):
        _fields_ = [("geometry",Geometry),("timing",Timing)]
    rom = rom_path.read_bytes()
    buf = c.create_string_buffer(rom)
    game = Game(str(rom_path).encode(), c.addressof(buf), len(rom), None)
    lib.retro_load_game.argtypes = [c.POINTER(Game)]
    lib.retro_load_game.restype = c.c_bool
    lib.retro_get_system_av_info.argtypes = [c.POINTER(AV)]
    lib.retro_init()
    loaded = False
    try:
        loaded = lib.retro_load_game(c.byref(game))
        if not loaded:
            raise ValueError("mGBA no pudo cargar la prueba")
        info = AV()
        lib.retro_get_system_av_info(c.byref(info))
        for _ in range(18):
            lib.retro_run()
        if capture_pixels:
            if pixel_result is None:
                raise ValueError("mGBA no entregó los píxeles del contador")
            return pixel_result
        return samples, info.timing.sample_rate
    finally:
        if loaded:
            lib.retro_unload_game()
        lib.retro_deinit()


def main():
    d = Path(sys.argv[1])
    core = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    for i, expectation in enumerate((131072/298, 131072/149, None, 131072/298, 131072/298, 131072/298, "sweep", "long","short",None, 65536/149, 32768/149, 65536/149)):
        data = (d/f"psg-{i}.pcm").read_bytes()
        samples = tuple(x[0] for x in struct.iter_unpack("<h", data))
        if expectation in ("long","short"):
            short = expectation == "short"
            edges, repeat = noise_pattern(samples, 32768, short)
            if core:
                ns, nr = native(core, d/f"psg-{i}.gba")
                ref_edges, ref_repeat = noise_pattern(ns, nr, short)
                if abs(edges-ref_edges)>.055 or abs(repeat-ref_repeat)>.10:
                    raise ValueError("ruido fuera de la referencia mGBA")
                print(f"PASS ruido {'7' if short else '15'}-bit: transiciones {edges:.3f}/{ref_edges:.3f}, repetición {repeat:.3f}/{ref_repeat:.3f}")
            else:
                print(f"PASS ruido {'7' if short else '15'}-bit: transiciones {edges:.3f}, repetición {repeat:.3f}")
            continue
        if expectation == "sweep":
            early, late = sweep(samples, 32768)
            if core:
                ref_early, ref_late = sweep(*native(core, d/f"psg-{i}.gba"))
                if abs(early-ref_early)>40 or abs(late-ref_late)>65:
                    raise ValueError("el barrido se apartó de la referencia")
                print(f"PASS barrido Java {early:.1f} → {late:.1f} Hz / mGBA {ref_early:.1f} → {ref_late:.1f} Hz")
            else:
                print(f"PASS barrido Java {early:.1f} → {late:.1f} Hz")
            continue
        if expectation is None:
            decay(samples, 32768)
            if core:
                decay(*native(core, d/f"psg-{i}.gba"))
            print("PASS reducción de la envolvente" + (" en Java y mGBA" if core else " en Java"))
            continue
        freq, duty = pitch(samples, 32768)
        fraction = 0.5 if i>=10 else (0.5, 0.25, 0.0, 0.125, 0.75, 0.5)[i]
        if i == 10:
            wave_peak=max(samples)-min(samples)
        if i == 12 and (max(samples)-min(samples))*4 != wave_peak*3:
            raise ValueError("el volumen al 75 % no coincide con el de referencia Java")
        if abs(freq-expectation) > 3 or abs(duty-fraction) > 0.035:
            raise ValueError(f"tono Java {freq:.2f} Hz, ciclo {duty:.3f}")
        if core:
            ref, _ = pitch(*native(core, d/f"psg-{i}.gba"))
            if abs(freq-ref)>3:
                raise ValueError(f"frecuencia Java {freq:.2f} vs mGBA {ref:.2f}")
            print(f"PASS frecuencia Java {freq:.2f} Hz / mGBA {ref:.2f} Hz")
        else:
            print(f"PASS tono Java {freq:.2f} Hz, ciclo {duty:.3f}")


if __name__ == "__main__":
    main()
