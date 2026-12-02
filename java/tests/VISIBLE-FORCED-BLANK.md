# Mid-frame forced-blank differential

Run `bash java/check-visible-forced-blank.sh /path/to/trusted/mgba_libretro.so`.
The fixture is an original ARM program. It writes a red backdrop while
forced blank is on, polls VCOUNT, clears forced blank on line 80, and
stops changing the display. The independent mGBA probe must show exactly
80 white and 80 red lines in its second captured frame and stable red in
its third. The detached JVM must preserve that mixed frame at least once
(particular startup frame numbering is intentionally not assumed), and
must end red. It currently produces red for all four frames and exits
nonzero after the independent/stable controls pass. Do not add to a
green gate until visible blanking is recorded.

The isolated defect is deferred composition from final DISPCNT, not
solely capture phase: no JVM frame shows the transient, whereas the
mGBA reference does. At the source revision, the per-line raster
captures scroll, windows, blend, mosaic and affine data but not forced
blank; the renderer reads final DISPCNT. This finding supports a PPU
accuracy task around line/pixel timing, not a per-game translation
exception or a hardware claim. Write timing within a single scanline
is a separate precision question.

The official public ZenF Rust export (author source revision 9ca69a3,
SHA256 5622c454b8a03714eab09895e15d8768cf1d9b03ae2821c41892c39ec4bc1932)
was a motivating differential. Java captures frame 1 and 2 matched mGBA
frames 2 and 3, Java frame 3 matched mGBA frames 5–7, and both stabilized
by frame 9. Java frame 4 matched none of mGBA frames 1–16 (best: 1126
RGB5 pixels off). ZenF also changes video memory and enables layers
during startup; this small synthetic test demonstrates one class of
error, not a full causal explanation for that frame. No ROM or
framebuffer is part of this test's committed files.
