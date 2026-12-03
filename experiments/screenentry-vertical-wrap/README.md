# Vertical wrap from logical row 63 to row 0

Run `bash check.sh MGBA_0_10_5_CORE SCRATCH_DIRECTORY` with a JDK,
Node, Python and GNU ARM binutils. Reuses the mixed-opacity 4bpp
and 8bpp text tiles in a small original guest; each variant
translates to two blocks. Java runs strictly detached after
removal of the generated input ROM.

Both 32×64 text layers have distinct colors at their first and last
logical tile rows. Scroll Y=504 draws the last eight map pixels and
then the first eight, because (504+y) mod 512 wraps at output y=8.
BG0 uses physical screenblocks 24/25 and BG1 uses 28/29. The following
physical blocks 26 and 30 contain different visible tiles as canaries;
a renderer that walks into a third block instead of wrapping may show
the wrong row. The control toggles these off-map entries without
changing any visible pixels. A separate zero-scroll control shows
row zero at the top and no wrapped row.

Analytic per-pixel output, pinned local mGBA 0.10.5 and detached JVM
match all 38,400 RGB555 pixels at F4 across all three variants.
The first eight pixels of map height in the zero-scroll control
equal the eight output rows after the wrap. No data of any title,
Android, window timing or production code is involved.
