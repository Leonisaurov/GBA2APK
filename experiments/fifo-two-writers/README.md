# Two DMA writers targeting one Direct Sound FIFO (diagnostic)

Run with the pinned local mGBA 0.10.5 libretro core; requires ARM GNU
binutils, Python, Node, Java. Set ARM_NONE_EABI_PREFIX and JAVA_HOME as
needed, then: bash check.sh /path/to/GBA2APK /path/to/mgba_libretro.so

Original bounded control guest arms DMA1 and/or DMA2 in repeat mode with
IRQ masks, each from a disjoint IWRAM range, both to FIFO A. The four
scenarios retain singleton controls and vary programming order. A guest
independent timer and marker bound the first refill and nonzero PCM.
The pinned state layouts reveal runtime DMA1/2 source cursor offsets
0x260/0x270, validated by separate singleton scenarios. Guest IF only
shows the fired completion interrupt; JVM observers confirm all four
actual source word reads. Magnitude isn't compared across engines.

DMA1-then-DMA2: mGBA consumes the last configured channel (DMA2);
JVM selects DMA1 due to numeric search order. Reverse order agrees.
This is local mGBA evidence for these configurations; no claims about
physical hardware or handling of a disabled owner, DMA bus arbitration,
same-edge interrupt timing, or a generalized 'last writer always wins'.
The negative expected mismatch is intentional. No production code,
real ROM, output waveform, or persistent emulator state is used.

Run check-lifecycle.sh with the same arguments to test six ownership
transitions after DMA1 then DMA2 were programmed for FIFO A:

1. Disable last owner: no transfer, no fallback or interrupt in mGBA.
2. Rewrite DMA2 destination to B while enabled: old latched A continues.
3. Disable DMA2, write B, re-enable: DMA2 cursor +32 instead of +16;
   A produces no sample. This supports two refills' worth of source data,
   not a claim about cycle arbitration or actual hardware hidden state.
4. Reset FIFO A: owner DMA2 still transfers.
5. Master sound off then on: owner DMA2 still transfers.
6. Disable/re-enable DMA2 with unchanged A destination: DMA2 transfers.

Current JVM transfers DMA1 in all six and the tests explicitly assert
the mismatch. Modes 1 and 3 are why replacing numeric priority with
a naive "last currently enabled channel wins" would be insufficient,
and this package contains no such default change.
