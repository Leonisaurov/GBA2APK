# Explicit visual state at a released frame boundary (JVM experiment)

Run `bash experiments/visual-state-subset/check.sh` with Node, JDK,
Git and the GNU ARM binutils (`ARM_NONE_EABI_PREFIX` when non-default).
The normal compiler produces detached Java for an original Mode3+OBJ
364-byte ARM fixture; the ROM is deleted before JVM execution.
Only a staged copy of Game.java receives the capability marker.

This narrow subset codec is independent of the logic-only slot
format (schema 2). It explicitly serializes the admitted CPU and
timer phase, permitted LCD/MMIO registers, two EWRAM words, complete
VRAM, PRAM and OAM, and the last published 240×160 ARGB image. The
fixture has a changing RGB555 Mode3 pixel, a nonempty bitmap OBJ tile,
red OBJ palette entry and its OAM placement; it refuses invalid hardware
values and any data outside its audited visual shape. Published scanout
is included because it is an observation of prior drawing, not
necessarily reconstructible from live VRAM at the save boundary.

The real InstantSlots decoder stages a fresh Game and validates its
entire subset before owner-thread publication under the offline lease.
F4's last published pixels match immediately on restore; after replay,
F7 matches all 38,400 pixels, video memories, LCD/MMIO, EWRAM, CPU and
timer state of uninterrupted execution. A different input branch
gives a different capture. In separate well-formed envelopes, corrupt
VRAM, PRAM or OAM refuses and does not alter the current game; an
attempt from inside the active raster and a logic-only instance also
refuse. No silent rebuilding of lost partial scanlines.

ROM/build/phase checks are compatibility/admission checks only, not
authenticity. Does not cover other LCD modes, live raster history,
arbitrary palette/OAM edits, timing changes mid-frame, audio/DMA/IRQ,
battery/Link, Android slots, or production integration.
