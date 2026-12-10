# VBlank cannot change a completed visible field

Opt-in diagnostic: `bash java/check-vblank-display-visibility.sh /path/to/trusted/mgba_libretro.so`.
It creates a 2 KiB synthetic ARM program, not a game ROM. A green tile is
initialized while BG0 is off and a red backdrop is visible. After a
full visible field, the guest enables BG0 at VCOUNT 160. No forced blank,
palette change, scroll, sprites, affine, or VRAM writes occur at that
transition. The oracle has a stable red field and a subsequent green
field; the detached runtime's observer additionally anchors the write
to the **end of its own second visible field**, before asserting the
presentation. Thus a global host startup frame-number offset does not
explain the failure. Before the fix, all 38,400 pixels in
that field were incorrectly green. The corrected frame is solid red.

Evidence from the official ZenF startup previously tested: its Java F4
block observer first reached VBlank at line 160, cycle 197122,
DISPCNT=0x1140. VRAM was written during VBlank and BG1 was enabled
around line 226 (DISPCNT=0x1340). At the end of F4 the rendered pixels
differed from mGBA's matching backdrop phase by 1126 RGB5 pixels.
Restoring only the VRAM already present on entry to VBlank, or only
the earlier display-enable register, eliminates all 1126 differences.
This is causal evidence for post-display state leaking into deferred
composition, not a claim that all startup phases now align.

The runtime composes the completed visible raster on entry to VBlank,
before the VBlank interrupt request or DMA, and publishes it at wrap.
The same probe checks that VBlank DMA changes live palette memory without
recoloring the already drawn field, the interrupt still becomes pending,
and logic-only steps advance time while retaining the prior capture.
A later rendering step publishes at wrap, not while the guest is in VBlank.
A restored/diagnostic step that starts after the entry edge cannot recover
the unseen visible state and retains its existing wrap fallback. This
fix does not reproduce arbitrary mid-visible VRAM changes or sub-line
effects within the deferred renderer.
