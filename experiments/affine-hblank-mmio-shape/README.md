# Field-based affine HBlank DMA admission (experimental)

`bash check.sh SCRATCH_DIRECTORY` requires a JDK and ARM binutils,
and builds one original 4 KiB ARM test. The distinct fixture arms
DMA3 to BG3X low with four halfwords, not the BGX program's DMA0
to BG2X with 240. Both default and experimental zero-ROM JVM paths
settle to the same register data; the experiment verifies four
separate timed writes, one completion, DMA3 IF and enable clear,
plus preservation of BG3X high and BG2X. No visible geometry is
used to admit the request.

The diagnostic overlay uses a field-based shape, not equality of
a particular control/count word: channel 0–3, enabled one-shot,
ordinary visible HBlank trigger, 16-bit, fixed exact BG2X/BG3X
low destination, incrementing source. Source must be aligned,
canonical, fully materialized IWRAM. Use the count latched on
enable, bounded to 1–256, allowing up to 516 modeled cycles
while excluding overlap with the next same-phase HBlank trigger.
IRQ request is permitted, with IF at completion, not service
validation. No arbitrary IO address, high half, Y, mirrors,
EWRAM, widths other than halfword, decrement/fixed source,
destination reload, special request, repeat, VBlank, or other
armed/queued channels. The pure negative checks exercise these
admission restrictions; they do not execute invalid transfers.

Exclusion here means no **new** timed dispatch, preserving legacy
fallback, not claiming correct timing for excluded policies. No
changes to production, latch timing, same-cycle tie policy, device
clock or hardware claims. This extends only the tested admission
shape; it does not expand the earlier BG2X-specific visible latch
to BG3X.
