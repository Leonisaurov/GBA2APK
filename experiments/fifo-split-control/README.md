# Split Direct Sound FIFO request-routing discriminator

Run bash check.sh path/to/GBA2APK path/to/pinned-mgba_libretro.so.
Set ARM_NONE_EABI_PREFIX and JAVA_HOME as needed. All fixtures are original
synthetic guest code, transient and detached for Java. No waveforms saved.

The four cases independently choose normal/crossed programmed destinations
and which FIFO uses the sole timer that overflows during the 1280-cycle
window. Both DMA channels are armed in repeat mode. Distinct IWRAM source
cursor increments, JVM word observers, guest IF and sample presence confirm
which transfer was selected. The other timer has a slow 64-prescaled
65536-count period and does not overflow in the measured window.

Pinned mGBA 0.10.5 and current Java execute:
  normal FIFO A clock: DMA1, IF 0200
  normal FIFO B clock: DMA2, IF 0400
  crossed FIFO A clock: DMA2, IF 0400
  crossed FIFO B clock: DMA1, IF 0200
Each observed mover reads four words/+16 bytes and the routed FIFO sounds.

Independent NanoBoyAdvance v1.8.2 source predicts FIFO A requests DMA1,
FIFO B requests DMA2 regardless of programmed DMA destination. Its APU
selects a FIFO occasion by timer, then the DMA dispatcher chooses the
fixed channel; priority scheduling is a separate mechanism. This is a
source-derived result, not an executed NBA test. Nintendo's block
diagram is consistent with that fixed wiring, but does not independently
measure what happens in the crossed/dual-writer cases. mGBA 0.10.5 source
shows the competing destination-selected model. The conflict is not
resolved by this experiment, and no default behavior change follows.

Sources:
- Nintendo AGB Programming Manual pp.85–87:
  https://mutantstargoat.com/~nuclear/tmp/gba_prog_manual.pdf#page=85
- NanoBoyAdvance v1.8.2 DMA Request:
  https://raw.githubusercontent.com/nba-emu/NanoBoyAdvance/v1.8.2/src/nba/src/hw/dma/dma.cpp
- NanoBoyAdvance v1.8.2 APU timer overflow:
  https://raw.githubusercontent.com/nba-emu/NanoBoyAdvance/v1.8.2/src/nba/src/hw/apu/apu.cpp
- mGBA 0.10.5 FIFO binding:
  https://raw.githubusercontent.com/mgba-emu/mgba/0.10.5/src/gba/audio.c
