# Interrupt acknowledgment write width
The synthetic guest masks CPU IRQ entry, raises pending Timer0 and immediate
DMA0/DMA3 events, then writes IE/IF and records byte, halfword, and word loads.
Timer0 is used only to establish a low-byte flag: a translated block boundary
before sampling is intentional, and neither IRQ entry nor elapsed-cycle parity
is measured. Seven access shapes by seven masks run at two placements in each
ISA (196 sequences, 1,568 observations). All four ROMs are compiled with
`--no-cartridge --audit` and deleted before the generated Java is built or run.

The agreed 140 sequences include byte writes to either IE lane, halfword
writes to IE and IF, and word writes spanning IE+IF. For the 56 IF byte-write
sequences, Java acknowledges only ones in the addressed lane. mGBA clears the
opposite pending byte as well, even when the written byte is zero (for example,
pending `0x0908` becomes `0x0008` on writing zero to IF+0). This is consistent
with pinned mGBA merging the untouched lane in
[GBAIOWrite8](https://github.com/mgba-emu/mgba/blob/26b7884bc25a5933960f3cdcd98bac1ae14d42e2/src/gba/io.c#L724-L728)
before applying the [write-one-to-clear mask](https://github.com/mgba-emu/mgba/blob/26b7884bc25a5933960f3cdcd98bac1ae14d42e2/src/gba/io.c#L575-L577).
The fixture pins the two different outcomes rather than treating mGBA as proof
of physical byte-lane behavior. Reserved IE bits are excluded. No production
behavior changes; physical GBA confirmation is outstanding.

Run from the repository root:

    node tools/tests/detached-irq-ack.js /path/to/mgba_libretro.so
