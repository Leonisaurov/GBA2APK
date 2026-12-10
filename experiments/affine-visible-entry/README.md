# BG2X visible-entry latch across three real timed DMA beats

Run `bash check.sh SCRATCH_DIR` with GNU ARM binutils, Node and a JDK.
The script builds one original ARM guest, translates two blocks, and
executes the detached JVM after deleting the fixture ROM. The only
Game changes are a temporary overlay. The guest draws a Mode 3 source
row and actually arms DMA0 for three 16-bit IWRAM beats to BG2X.

The experimental admission is intentionally fixture narrow: one-shot,
fixed destination BG2X low, materialized canonical IWRAM, rejecting
other armed/queued DMA channels. It calls the existing Game timed DMA
opt-in and inserts a **test stimulus delay of 219 cycles**, not an
estimated hardware activation cost. Through Game's normal device
deadline loop, writes commit at 1230/1232/1234 around line 1 entry
at 1232, and completion is at 1235. The MMIO register and running
affine cursor may keep changing, but the visible-entry sample is
held separately. With PPU-first tie, row 1 white pixel is at x5;
with DMA-first tie, it is at x4. Both later render row 2 at x3.
The unenabled control retains x3 on rows 1 and 2; all other pixels
on the checked rows are exact black in each case.

Arbitration at the existing scheduler and CPU stalls are reused.
The probe rejects mixed DMA arbitration rather than extrapolating.
It checks no DMA IF before/same-cycle sample, one completion after
all writes, advanced source/unchanged destination and one-shot
enable clear. The guest leaves IE/IME off, so the probe verifies
completion/request (IF), **not** guest handler entry, IRQ delay
through CPU blocks, timer contention, repeat, reprogramming or
partial snapshot state.

Neither equality order is asserted as hardware behavior. No local
raster-precise alternate emulator was verified for this test. The
experiment exercises BG2X, these line starts and a stationary
vertical source; it is not a general mid-line affine model. It does
not attempt BGX itself and supplies no default runtime change.
