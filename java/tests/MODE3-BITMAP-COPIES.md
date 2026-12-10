# Detached Mode 3 RGB555 bitmap reads

Run `bash java/check-mode3-bitmap-copies.sh`. The synthetic guest sends
two distinct adjacent images through the same exact Thumb blitter. The
checks cover relocatable call sites, width/height, odd-width leading
and trailing halfwords, paired 32-bit pixels, unaffected VRAM neighbors,
wrong call ownership, truncated geometry, and unaligned/cross-image
reads. No test input is shipped as an APK asset.

The compiler recognizes the full relative blitter shape and its exact
local graphics constants. A direct BL must have an adjacent proven
PC-literal R0 image pointer. Dimensions and 15-bit pixel count determine
the end-exclusive source interval; partial overlaps are rejected.
The runtime uses the original LR, original R0 at headers, and both the
saved link and saved source from the established stack frame for
remaining reads. Only the original read instruction is projected.
The compiled clipping, MMIO, flags, memory writes, and return paths
remain unchanged. There is no general cartridge read.

Independent holdout (author's `wzzt/2048-gba` 1.01): detached/empty
profile was blocked at frame 3 before this change. It now reaches
frame 36 with no keys and matches all 38,400 RGB5 pixels of the
independent mGBA reference at frame 36. An input replay (Start at
zero-based frame 40, released 41) completes frame 45, but encounters
an unproven caller selecting bitmap 0802bf14 in frame 46. Neither that
caller nor subsequent gameplay was admitted by this patch. Stop there
rather than granting access simply because another caller happens to
own that same image. No APK/phone behavior is claimed.

## Callee-saved Thumb alias callers

A second admitted caller shape has an immediate PC-literal load of a
callee-saved r4–r7, two immediate coordinate setup instructions and
an exact zero-offset Thumb register copy into r0 before BL. The
runtime checks the original alias saved on the stack, not the
blitter's reused work register. A second call is admitted only after
the exact same blitter returns, a constrained zero-selector branch,
and an exact new copy from that same saved alias. A malformed branch
or a mismatched alias cannot access the asset. The nonzero control
path still skips the second draw.

In the independent Start replay, this crosses both prior unproved
calls to the small menu bitmap in frame 46; the remaining blocker
is now a different non-bitmap read, x/y coordinate words at 08001854
from 08000b76 (block PC). Frames 43 and 45 do not match same-number
mGBA RGB5 screenshots; the replay does not yet establish parity or
gameplay. No input path reaches the later movement event.
