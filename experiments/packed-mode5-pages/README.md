# Complete hidden Mode 5 pages

Run bash experiments/packed-mode5-pages/check.sh after /path/to/mgba_libretro.so
with GNU ARM binutils, Node, Python and JDK. The mGBA argument enables an
independent oracle (tested Libretro 0.10.5). Before this change, the same
fixture in before mode reproduces the first unmaterialized read at
0x08001000 (Thumb PC 0x08000300). The input is synthetically generated
and deleted before the detached JVM runs.

An original ARM/Thumb program stages a complete 160x128 RGB555 image in
each hidden page and switches with A. It explicitly sets a black backdrop,
so the right 80 columns and bottom 32 rows remain black. The fixture
varies raw bit 15 independently of color; generated typed halves must
preserve the bit in VRAM even though it does not affect RGB5. Four
detached stable frames and both mGBA pages match the complete 240x160
raster. The probe checks exact raw first/last words and untouched OBJ
boundary canaries, as well as live mode/page/BG2/blank and range guards.

The compiler requires the real DISPCNT setup, the exact literal packed
loader and 40,960 bytes (a complete 0xa000-byte hidden page). This is not
the same type as Mode 4 indexed bytes, and Mode 3 setup cannot certify it
either. Does not support regions of arbitrary size, visible pages, DMA
transfer shapes, or manually supplied observations. Guest stores, page
selection and runtime rendering are unchanged.

For the additional Factory test use:

    bash experiments/packed-mode5-pages/check-rhino.sh /path/to/babel.js /path/to/rhino.jar

It checks dependency hashes, applies standard Babel staging, compiles the
unmodified production Bridge and Rhino entry methods into a minimal
temporary host (not an Android or D8 build), then runs the real pinned
Rhino. It compares all emitted Java byte-for-byte with Node's Factory
flags and executes the generated JVM guard/VRAM probe without the ROM.
