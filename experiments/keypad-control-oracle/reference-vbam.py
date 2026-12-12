#!/usr/bin/env python3
"""Read the authored keypad witness from a trusted VBA-M libretro core's EWRAM."""
import ctypes as c
from pathlib import Path
import struct
import sys

class Game(c.Structure):
    _fields_ = [("path", c.c_char_p), ("data", c.c_void_p), ("size", c.c_size_t), ("meta", c.c_char_p)]

class System(c.Structure):
    _fields_ = [("name", c.c_char_p), ("version", c.c_char_p), ("extensions", c.c_char_p),
                ("need_fullpath", c.c_bool), ("block_extract", c.c_bool)]

class Variable(c.Structure):
    _fields_ = [("key", c.c_char_p), ("value", c.c_void_p)]

def main():
    core = c.CDLL(str(Path(sys.argv[1]).resolve(strict=True)))
    info = System()
    core.retro_get_system_info.argtypes = [c.POINTER(System)]
    core.retro_get_system_info(c.byref(info))
    if info.name != b"VBA-M" or info.need_fullpath:
        raise RuntimeError("Expected VBA-M core with in-memory ROM support")
    bios_disabled = c.create_string_buffer(b"disabled")

    # The frontend does not render variadic log arguments.
    quiet = c.CFUNCTYPE(None, c.c_uint, c.c_char_p)(lambda level, fmt: None)

    def environment(command, ptr):
        if command == 27:  # RETRO_ENVIRONMENT_GET_LOG_INTERFACE
            c.cast(ptr, c.POINTER(c.c_void_p))[0] = c.cast(quiet, c.c_void_p)
            return True
        if command == 15:  # RETRO_ENVIRONMENT_GET_VARIABLE
            var = c.cast(ptr, c.POINTER(Variable)).contents
            if var.key == b"vbam_usebios":
                var.value = c.addressof(bios_disabled)
                return True
        # Supply no firmware or system directory. Accept default pixel format request.
        return command == 10

    pad_id = 8 if int(sys.argv[3]) == 1 else 0
    callbacks = {
        "environment": c.CFUNCTYPE(c.c_bool, c.c_uint, c.c_void_p)(environment),
        "video_refresh": c.CFUNCTYPE(None, c.c_void_p, c.c_uint, c.c_uint, c.c_size_t)(lambda *_: None),
        "audio_sample": c.CFUNCTYPE(None, c.c_int16, c.c_int16)(lambda *_: None),
        "audio_sample_batch": c.CFUNCTYPE(c.c_size_t, c.c_void_p, c.c_size_t)(lambda _, count: count),
        "input_poll": c.CFUNCTYPE(None)(lambda: None),
        "input_state": c.CFUNCTYPE(c.c_int16, c.c_uint, c.c_uint, c.c_uint, c.c_uint)(lambda port, dev, index, key: ((1 << pad_id) if key == 256 else int(key == pad_id)) if port == 0 and dev == 1 else 0),
    }
    for name, callback in callbacks.items():
        setter = getattr(core, "retro_set_" + name)
        setter.argtypes = [type(callback)]
        setter(callback)
    rom = Path(sys.argv[2]).read_bytes()
    blob = c.create_string_buffer(rom)
    game = Game(b"keypad-fixture.gba", c.addressof(blob), len(rom), None)
    core.retro_load_game.argtypes = [c.POINTER(Game)]
    core.retro_load_game.restype = c.c_bool
    core.retro_get_memory_size.argtypes = [c.c_uint]
    core.retro_get_memory_size.restype = c.c_size_t
    core.retro_get_memory_data.argtypes = [c.c_uint]
    core.retro_get_memory_data.restype = c.c_void_p
    core.retro_set_controller_port_device.argtypes = [c.c_uint, c.c_uint]
    core.retro_init()
    try:
        if not core.retro_load_game(c.byref(game)):
            raise RuntimeError("VBA-M rejected the synthetic fixture")
        try:
            core.retro_set_controller_port_device(0, 1)
            for _ in range(3):
                core.retro_run()
            ram = core.retro_get_memory_data(2)  # RETRO_MEMORY_SYSTEM_RAM
            if not ram or core.retro_get_memory_size(2) != 0x40000:
                raise RuntimeError("VBA-M did not expose the expected EWRAM")
            raw = c.string_at(ram + 0x300, 54)
            mark, keys = struct.unpack_from("<HH", raw)
            if mark != 1:
                raise RuntimeError("VBA-M did not execute to the fixture completion witness")
            pairs = struct.unpack_from("<24H", raw, 4)
            late = struct.unpack_from("<H", raw, 52)[0] >> 12 & 1
            print(f"{keys:04x}", *(f"{pairs[i+1]:04x}:{(pairs[i] >> 12) & 1}" for i in range(0, 24, 2)), f"late:{late}")
        finally:
            core.retro_unload_game()
    finally:
        core.retro_deinit()

if __name__ == "__main__":
    main()
