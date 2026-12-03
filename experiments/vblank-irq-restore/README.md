# VBlank service journal across a JVM test checkpoint

Run `bash check.sh SCRATCH_DIRECTORY` with GNU ARM binutils, Node and a
JDK. Builds only the existing 4 KiB `vblank-irq-clock` guest, then runs
the detached JVM with zero cartridge bytes. This exercises the existing
diagnostic `Headless.checkpointOutsideRaster`, not Android slots,
battery SRAM or a cross-engine snapshot.

After F4, checkpoints with and without a passive block observer are
byte-identical. Restore to a fresh Game does not install the source
observer, and restore to a Game with its own observer does not replace
that observer. Cold and restored F5–F8 are exact for CPU registers and
status, frame and cycle, timer counts and prescaler remainder,
interrupt enable/pending registers, and both guest IRQ journals.

The skip control disables IME for F5, executes its time normally,
checks that IF latched VBlank without handler service, acknowledges
that request and reenables IME. Cold and restored runs with this same
skip agree. The next Timer0 sample has one interval of 8778 ticks vs
4389 normally, at VCOUNT160, with 7 rather than 8 total services. This
separates skipping an IRQ service from skipping an emulated frame.

In scope: completed frame boundaries and the existing synthetic
scheduler path. This does not certify snapshots taken with IRQ in
flight or with a transient raster, Link, timed DMA or private callback
grants. Also, in unrelated code the presence of an observer may disable
private fast paths, so this equality is not a guarantee of universal
observer transparency.
