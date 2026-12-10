# Whole packed Mode 4 pages, with the original page selector

An ordinary synthetic ARM/Thumb guest uploads two complete 240x160 indexed
frames through the previously witnessed packed word copier, then selects
between them with A. The calls copy into the hidden VRAM page while the
opposite page is selected, then ordinary guest code presents the frame.
Before this change, Mode 4 is not a recognized packed resource and the
first read of the header (0x08001000, PC 0x08000300 Thumb) fails in a
detached build. Run the original and patched versions respectively with:

    bash experiments/packed-mode4-pages/check.sh before /path/to/mgba_libretro.so
    bash experiments/packed-mode4-pages/check.sh after /path/to/mgba_libretro.so

Requires GNU ARM binutils, Node, Python and JDK. No real game ROM is used.
The optional local mGBA argument enables independent raster comparison;
tested against Libretro 0.10.5. The JVM input .gba is deleted before tests.

Compiler scope: exactly 38,400 bytes; direct literal source and destination
of the exact original word copier; a nearby observed Thumb STRH to
DISPCNT proving Mode 4, BG2 and the inactive page; no overlap with
producer instructions, their literal pools or copy body; at most eight
bitmap resource records per ROM. A Mode 4 record also requires fresh
matching discovery and cannot be imported as manual observations. The
emitted guard checks live mode, page bit, forced blank, BG2, exact source
and owner destination. The guard does not change the real stores or
screen timing and does not materialize the gap between the pages.
Mode 5, partial updates, visible-page writes, and BIOS/DMA-only copy
shapes remain out of scope. No runtime or Factory schema change.

mGBA and the detached JVM compare both pages at RGB5, including button
selection. JVM checks also reject wrong live page/mode/BG2/blank bits,
wrong destinations and out-of-range loads, and ensure real guest
execution leaves the page padding and OBJ boundary untouched.

The newly reached prepared-resource path also exposed an existing
Factory shim mismatch: its paged halfword iterables have no concat
method. The two small ordered scans now work for arrays and iterables
without materializing their combined results.

Run `bash experiments/packed-mode4-pages/check-rhino.sh babel.js rhino.jar`
with the project's exact pinned dependencies for real Rhino/Node parity of
the two emitted image assets through the staged Factory compiler. This is
in addition to the mGBA and detached JVM display reference, not a test on Android.
