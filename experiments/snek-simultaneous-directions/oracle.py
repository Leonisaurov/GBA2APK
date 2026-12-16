#!/usr/bin/env python3
"""Read bounded movement events from local mGBA libretro."""
import argparse
import ctypes as c, os, sys
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("core_path", type=Path)
parser.add_argument("rom_path", type=Path)
parser.add_argument("--frames", type=int, default=12)
parser.add_argument("--keys", default="", help="replay índice de cuadro cero-based:máscara GBA hex")
parser.add_argument("--wall-states", action="store_true", help="emit length/position transitions for the wall/restart holdout")
args = parser.parse_args()
if not 1 <= args.frames <= (560 if args.wall_states else 320):
    parser.error("límites de cuadros incorrectos")
keys, keymask = {}, 0
if args.keys:
    try:
        for item in args.keys.split(","):
            index, mask = item.split(":")
            index, mask = int(index), int(mask, 16)
            if index in keys or not 0 <= index < args.frames or not 0 <= mask <= 0x3ff:
                raise ValueError()
            keys[index] = mask
    except ValueError:
        parser.error("entrada inválida: índice único de cuadro y máscara hex GBA de 10 bits")

# libretro joypad IDs are not the GBA KEYINPUT bit order.
engine_keys = {8:1, 0:2, 2:4, 3:8, 7:16, 6:32, 4:64, 5:128, 11:256, 10:512}
core_path, rom_path = args.core_path, args.rom_path
core = c.CDLL(str(core_path.resolve()))
Env = c.CFUNCTYPE(c.c_bool, c.c_uint, c.c_void_p)
Vid = c.CFUNCTYPE(None, c.c_void_p, c.c_uint, c.c_uint, c.c_size_t)
Audio = c.CFUNCTYPE(None,c.c_int16,c.c_int16)
Batch = c.CFUNCTYPE(c.c_size_t,c.c_void_p,c.c_size_t)
Poll = c.CFUNCTYPE(None)
Input = c.CFUNCTYPE(c.c_int16,c.c_uint,c.c_uint,c.c_uint,c.c_uint)
pixfmt = 0
dir_raw = str(rom_path.resolve().parent).encode()

class MapDesc(c.Structure):
    _fields_=[("flags",c.c_uint64),("ptr",c.c_void_p),("offset",c.c_size_t),("start",c.c_size_t),("select",c.c_size_t),("disconnect",c.c_size_t),("len",c.c_size_t),("space",c.c_char_p)]
class Maps(c.Structure):
    _fields_=[("items",c.POINTER(MapDesc)),("count",c.c_uint)]
mapram=None

@Env
def env(cmd, data):
    global pixfmt,mapram
    if cmd&0xffff == 36:
        m=c.cast(data,c.POINTER(Maps)).contents
        for i in range(m.count):
            desc=m.items[i]
            if desc.start==0x02000000 and desc.ptr and desc.len>=0x600:
                mapram=desc.ptr+desc.offset
        return True
    if cmd == 10:
        proposed = c.cast(data, c.POINTER(c.c_int))[0]
        if proposed not in (0, 1, 2):
            return False
        pixfmt = proposed
        return True
    if cmd in (9, 31):
        c.cast(data, c.POINTER(c.c_char_p))[0] = dir_raw
        return True
    return False

@Vid
def video(*_):
    pass

callbacks = {
    "environment": env, "video_refresh":video, "audio_sample":Audio(lambda *_: None),
    "audio_sample_batch":Batch(lambda _, n: n), "input_poll":Poll(lambda: None),
    "input_state":Input(lambda port, device, index, button: int(port == 0 and device == 1 and index == 0 and bool(keymask & engine_keys.get(button, 0)))),
}
for name, cb in callbacks.items():
    f = getattr(core, "retro_set_" + name)
    f.argtypes = [type(cb)]
    f(cb)
class Game(c.Structure):
    _fields_ = [("path", c.c_char_p), ("data", c.c_void_p), ("size", c.c_size_t), ("meta", c.c_char_p)]
blob = c.create_string_buffer(rom_path.read_bytes())
game = Game(os.fsencode(rom_path.resolve()), c.addressof(blob), len(blob)-1, None)
core.retro_load_game.argtypes = [c.POINTER(Game)]
core.retro_load_game.restype = c.c_bool
core.retro_init()
if not core.retro_load_game(c.byref(game)):
    core.retro_deinit()
    raise SystemExit("mGBA no pudo cargar la ROM")
core.retro_get_memory_data.argtypes=[c.c_uint]
core.retro_get_memory_data.restype=c.c_void_p
core.retro_get_memory_size.argtypes=[c.c_uint]
core.retro_get_memory_size.restype=c.c_size_t

if not mapram: raise RuntimeError('mGBA did not expose EWRAM')
previous=-1
try:
    for frame in range(args.frames):
        keymask=keys.get(frame,keymask)
        core.retro_run()
        data=c.string_at(mapram,0x28)
        length=int.from_bytes(data[:2],"little")
        head=int.from_bytes(data[0x26:0x28],"little")
        if args.wall_states:
            state=(length,head&255,head>>8) if length==4 else (length,0,0)
            if state!=previous:
                print(frame+1,*state)
                previous=state
            continue
        if length!=4: continue
        if head!=previous:
            print(frame+1,head&255,head>>8)
            previous=head
finally:
    core.retro_unload_game()
    core.retro_deinit()
