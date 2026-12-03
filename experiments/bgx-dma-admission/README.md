# BGX F12: existing DMA opt-ins do not admit the transfer

Run with the already generated BGX detached classes from
`../bgx-holdout-geometry` (observed runtime revision `88b948a`):

```sh
javac --release 8 -cp "$FROZEN_CLASSES" -d "$SCRATCH" Probe.java
GBA2APK_REQUIRE_DETACHED=1 java -cp "$SCRATCH:$FROZEN_CLASSES:$FROZEN_RESOURCES" com.gba2apk.game.Probe
```

The probe compares F12 only with defaults, timed RAM DMA, and timed
video DMA (which enables the timed RAM scheduler underneath). The
38,400 pixels are byte-identical in all three; full-frame RGB8 CRC32
is `9d3dbc66`, with the bright column at x0. The timed clock runs,
and the video path latches DMA0 count 240, but neither opt-in admits
DMA0 into its timed scheduler. Only the probe is recompiled.

**Admission and rendering are separate.** The guest arms DMA0 count
240, halfword width, HBlank, fixed destination BG2X low-halfword.
Ordinary timed RAM DMA only admits resident RAM destinations. The
video exception is VBlank-only and PRAM/VRAM-only; BG2X is MMIO and
HBlank is trigger 2. The fallback loops through all 240 `wh` calls
without advancing time. Each updates the programmed reference and
the raster's affine cursor, leaving 239×256 as the next origin.
The only white source pixel at source x239 consequently appears at x0.

The existing beat scheduler can continue past HBlank: after activation,
read/write deadlines keep advancing and block CPU dispatch while
the bus is held. With its *model* costs (activation 2, entry 1,
IWRAM read 1, hypothetical MMIO halfword write 1), first write is
cycle 1011 and 111 beats commit before line start 1232. This gives
a candidate prefix origin 110×256, not a hardware or mGBA trace.
Later writes would still call the MMIO endpoint in the next line.
However, the current raster captures the affine cursor at HBlank,
after that line's visible span; simply opting in the BG2X endpoint
would not preserve a distinct visible-entry reference.

Next experimental boundary: admit only canonical fixed-destination
16-bit BG2X writes from a materialized, resident source with no other
armed device DMA, preserving trigger, busy/finish/IF and one-shot
state. Define separate reference backing value, running origin and
visible entry sample. Verify pre-/at-/post-visible-entry commits
independently, including tie priority. Do not choose line-entry versus
sub-line sampling from screenshot geometry or change default timing.
