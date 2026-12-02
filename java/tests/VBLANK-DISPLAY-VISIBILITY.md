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
explain the failure. Current result: 38,400 green pixels in the field
whose visible scanlines had no BG0. Remains opt-in, expected red.

Evidence from the official ZenF startup previously tested: its Java F4
block observer first reached VBlank at line 160, cycle 197122,
DISPCNT=0x1140. VRAM was written during VBlank and BG1 was enabled
around line 226 (DISPCNT=0x1340). At the end of F4 the rendered pixels
differed from mGBA's matching backdrop phase by 1126 RGB5 pixels.
Restoring only the VRAM already present on entry to VBlank, or only
the earlier display-enable register, eliminates all 1126 differences.
This is causal evidence for post-display state leaking into deferred
composition, not a claim that all startup phases now align.

Possible next experiment: finalize a visible raster when the PPU
crosses to VBlank, immediately before VBlank DMA and before any
guest can change state for the subsequent visible field. It must
present once, keep the existing audio/IRQ ordering, avoid re-render
at the frame wrap if a visible result is already available, and
treat partial/no-raster/logic-only calls explicitly. This would
not by itself recover mid-visible VRAM changes or sub-line effects.
No runtime changes in this reproduction.
