# BGX external PPU holdout: reference agreement is not enough

Run `bash check.sh MGBA_CORE BGX_ROM AUTHOR_EXPECTED_PNG SCRATCH_DIR` in
this directory with a JDK, Node, Python and Pillow. Supply the public
author BGX test binary and its independently published expected image
locally. The runner pins both and mGBA 0.10.5 by SHA-256 and builds only
the 1060-byte BGX test (91 blocks at the measured revision). Java gets
an empty input file and strict detached mode; mGBA loads the original.
No test ROM or picture is included here.

At F12 the 38,400 RGB555 pixels agree exactly between JVM and mGBA. The
bright line is at x0 on all 160 rows. The source's expected 1083×724
image is not an RGB555 dump; it has a visible first line at the left
edge but the remaining stripe at 54% of screen width (around x129 in
240-pixel coordinates). The test checks that geometry separately and
never counts raw PNG pixels as mismatches. Reference agreement does not
certify the hardware-intended rendering; the mismatch is shared by the
tested mGBA and current Java output. No second-emulator run or hardware
measurement is claimed.

The source constructs a single VRAM strip and uses long HBlank DMA to
write a BG2X ramp. The geometric disagreement is compatible with both
renderers sampling the completed burst instead of the in-flight value,
but this check does not trace writes or prove the underlying schedule.
The next measured interface is HBlank trigger → DMA beat writes → BG2X
sample, not more screenshot-based adjustment.
