# BGX: static resource evidence and the remaining timing question

Scope: one public BGX hardware-test program. This audit inspects an external
copy. No ROM, source code from the title, screenshots or reference captures
are part of these tests. The checker and the synthetic fixtures do not
replace the original instructions or DMA implementation.

| What was demonstrated | Static basis | What it does not demonstrate |
| --- | --- | --- |
| The program constructs a BGR555 row in VRAM. | The installed ARM initializer configures Mode 3 and BG2, initializes the affine coefficients, writes a uniform 239-pixel run and then a separate final pixel. A distinct palette write sets the backdrop to the run color. This is one row, not a cartridge bitmap or a 240×160 image. | Which VRAM address is sampled at any given display dot. The exact row contents do not predict the final frame. |
| The program constructs and schedules an affine-coordinate ramp. | An ARM stack loop writes 240 unsigned halfwords with stride 2 in memory and value step 256. The published source is the stack, with 16-bit transfers to a fixed BG2X low-halfword destination. The controller uses HBlank timing and the code polls VCOUNT and DMA enable. | The cycle of each DMA write, which write is visible to each sampling dot, reference carry/reload interaction, or what a scanline displays. The values are coordinates, not BGR555 pixels. |
| Both producers belong to the same installed IWRAM code bank. | The existing GNU startup-copy proof supplies the ROM-to-IWRAM interval; both recognizers independently verify ownership of their instructions and literal pools. | A successful right-to-left implication: recognizing the copy does not prove either producer, and recognizing both does not validate PPU timing. |

## Reproduce the combined structural check

Run `node tools/tests/bgx-resource-independence.js`. The same synthetic ARM
bank serves both validators; its bitmap is 240 pixels wide and its DMA ramp
has 48 entries. Changing only the display mode suppresses row evidence while
preserving ramp evidence. Changing only the DMA transfer width suppresses ramp
evidence while preserving row evidence. Removing the bank rejects both. None
of these checks attributes a pixel to either producer.

For a later timing validation, instrument the ordered events from DMA trigger
to MMIO writes to discrete BG fetches, including write width and dot/cycle
timestamps. Compare an independent expected dot pattern only after those
events line up, and report separately whether the expectation came from
hardware or an emulator. Until then report structural coverage, not pixel
parity or a fix for BGX stripes.
