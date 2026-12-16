#!/usr/bin/env python3
"""Read bounded movement events from local mGBA libretro."""
import argparse
import ctypes as c, hashlib, os
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("core_path", type=Path)
parser.add_argument("rom_path", type=Path)
parser.add_argument("--frames", type=int, default=12)
parser.add_argument("--keys", default="", help="replay índice de cuadro cero-based:máscara GBA hex")
parser.add_argument("--wall-states", action="store_true", help="emit length/position transitions for the wall/restart holdout")
parser.add_argument("--earn-record", choices=("food", "control"))
parser.add_argument("--save-out", type=Path)
args = parser.parse_args()
if bool(args.earn_record) != bool(args.save_out) or (args.earn_record and (args.keys or args.wall_states)):
    parser.error("record generation requires its own route and output")
if args.earn_record:
    for path, expected in (
        (args.core_path, "101987d9c95fdf92bcce8cafc128187f72b72c3318a7e4cc174ddf2be6105632"),
        (args.rom_path, "953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140"),
    ):
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            parser.error("record route requires the pinned core and author ROM")
if not 1 <= args.frames <= (560 if args.wall_states or args.earn_record else 320):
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
route=0
ate=growth=death=0
try:
    for frame in range(args.frames):
        keymask=keys.get(frame,keymask)
        if args.earn_record:
            keymask = 8 if 120 <= frame < 130 else (0, 0x80, 0x10, 0x40, 0)[route]
            if route == 0 and frame >= 201:
                route, keymask = 1, 0x80
        core.retro_run()
        data=c.string_at(mapram,0x2a if args.earn_record else 0x28)
        length=int.from_bytes(data[:2],"little")
        head=int.from_bytes(data[0x26:0x28],"little")
        if args.earn_record:
            food=int.from_bytes(data[6:8],"little")
            if length==5:
                head=int.from_bytes(data[0x28:0x2a],"little")
            if route==1 and length==4 and head==0x0e16 and args.earn_record=="food":
                if food!=0x0e1d:
                    raise AssertionError("unexpected food target at turn")
                route=2
            if route==2 and head==0x0e1d and food!=head:
                ate=frame+1
                route=3
            if length==5 and not growth:
                if not ate or head!=0x0d1d:
                    raise AssertionError(f"unexpected growth at F{frame+1}, head {head:04x}")
                growth=frame+1
            if previous>0 and length==0:
                death=frame+1
                break
            previous=length
            continue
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
    if args.earn_record:
        n=core.retro_get_memory_size(0)
        ptr=core.retro_get_memory_data(0)
        if n!=32768 or not ptr:
            raise AssertionError("stock SRAM aperture is not exactly 32 KiB")
        saved=c.string_at(ptr,n)
        expected=8 if args.earn_record=="food" else 4
        if not (death>0 and int.from_bytes(saved[:2],"little")==expected and
                (0 < ate < growth < death if expected==8 else ate==growth==0)):
            raise AssertionError(f"wrong record path: ate={ate} growth={growth} death={death} score={saved[:2].hex()}")
        with args.save_out.open("xb") as f:
            f.write(saved)
        print(f"PASS stock {args.earn_record}: ate={ate} grew={growth} returned={death} record={expected}")
finally:
    core.retro_unload_game()
    core.retro_deinit()
