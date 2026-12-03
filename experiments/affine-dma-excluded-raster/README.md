# Excluded-case regression: existing affine horizontal mosaic

Run `bash check.sh MGBA_0_10_5_CORE SCRATCH_DIRECTORY` with a JDK, Node
and GNU ARM binutils. The script uses one existing public-source
horizontal mosaic fixture (affine geometry, mosaic enabled), assembles
it without modifications, and translates it once. It tests local
overlays only, never the default runtime build or Android.

The original guest uses CPU halfword writes during HBlank to change
horizontal mosaic width (1→3→5), while the separate OBJ mosaic stays
at 4. Its behavior requires no timed affine DMA admission. Run both
the disabled control and a Game with experimental visible-entry latch
and field-based HBlank affine DMA admission enabled. Both render
identical full frames F1–F4, with no timed affine DMA admitted.

A standalone RGB555 row model checks all pixels at the transition
(F2 JVM) and steady state (F4 JVM), with the original fixture's
two-color OBJ control. The pinned mGBA 0.10.5 matches all 38,400 pixels
at each counterpart: F3 reference transition, F4 reference steady.
The transition alignment is the existing diagnostic contract; this
does not claim the engines start in the same phase or validate
hardware timing. It excludes a regression on this one orthogonal
register/scene; it does not cover arbitration among active channels.
