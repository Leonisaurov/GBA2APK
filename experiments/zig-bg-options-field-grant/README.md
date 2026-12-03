# Experimental Zig BG option field lease, not an options or map blob

`JAVA_HOME=/path/to/jdk bash experiments/zig-bg-options-field-grant/check.sh`
runs one original generated Java fixture for each recognized caller layout
(manager loaded from SP versus direct SP-relative ADD). Tests use 32x32 and
64x32 companion layout metadata, verify the actual AOT option field
writes, and require denial of the next companion read. An exact
register/pointer/LR tuple entered without retiring the caller BL is
denied, as is IME-on. Structural negatives include malformed format,
width, tag and alias mutations. The fixtures and copyrighted assets are
not needed at runtime; only source files are in this experiment.

Fields from the decoded consumer, in order: +9 u8 manual-placement
presence tag, +8 u8 screenblock, +7 u8 charblock, +4 u8 priority
presence, +3 u8 priority, +2 u8 BG ID, +0 u16 collision mask, +6 u8
explicit-size presence. +9 has only its low bit tested by the manual
branch (0x08001218 then 0x0800121e in the audited title), not a manual
placement enum payload. The +5 size byte is read only when +6 low bit
is set; this implementation rejects the explicit-size tag at admission,
does not install any permission for +5, and admits only canonical
inferred-size/automatic-placement options with explicit priority.
It emits scalar collision mask, priority and BG ID plus verified tag
semantics, never a generic record byte range. R3 is overwritten on both
paths after the prefix; no spill of the options pointer in that prefix.

The caller-specific lease is granted by the actual emitted BL after
updating guest PC/LR, then pinned to R2/R3, exact LR, Thumb, effective
IME off, caller-to-callee stack shape, per-site access width and ascending
read slots. It expires after the last field, under wrong dispatch/read,
at frame entry or IRQ. The companion data pointer R2 is a partner
identity check, not source authority. In particular +14 stays an
ordinary ROM read. Original guest loads outside the eight approved
sites, stack updates, store semantics and branch conditions remain.
This narrow experiment intentionally denies unresolved shapes; it
does not add an option to the shared product or Factory.

Optional cold: `bash experiments/zig-bg-options-field-grant/cold.sh ROOT ROM`
uses the previous queue, palette and composition experiments (optional
following args supply their source directories). For exact public
ZamGBA Tilemap Collision SHA-256
f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92,
the four options owners matched in both caller shapes, with just one
aligned literal per options base in the scoped audit (not proof against
computed indirect references). The first actual matching call yields
all eight fields, preserving prior 216 queue writes and the 256 RGB555
palette words. In one 128-block/one code-class build and no runtime ROM,
the next (deliberately denied) read is the separate map descriptor
LDRH +14 at Thumb 0x080011c2, address 0x08001b36; the runtime reports
block 0x080011be. No F1, APK, Android, or full-title support claim.
