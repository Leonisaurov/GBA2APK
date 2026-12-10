# Structure member ownership witness

Run `python3 experiments/dwarf-struct-padding/check.py` on Linux with host
GCC and GNU binutils. Compiling to 32-bit assembly and then an anonymous
object needs neither 32-bit libc nor an Android build.

Two generated C structs have the same stride, key offsets, symbol size, and
initializer bytes. Bytes 7 and 13 are padding in one layout and explicitly
initialized members in the other. The complete DWARF member layout
differentiates the cases; matching file bytes and selected offsets do not.

This is not a general DWARF parser or an ELF authentication tool. A
production proof would need independently authenticated build metadata,
full member extents and matching file-backed initializer bytes. Such proof
would not establish anything about later writes to the object. The
fixture does not alter translation or test an actual game.
