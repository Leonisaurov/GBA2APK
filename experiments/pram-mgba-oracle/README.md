# Independent PRAM lane and ownership oracle

Run bash experiments/pram-mgba-oracle/check.sh /path/to/mgba_libretro.so.
The harness also uses GNU ARM binutils, Node, Python and javac. Tested
against the local mGBA libretro 0.10.5 core. All test ROMs are made from
source, temporarily generated and removed before detached JVM runs.

An ARM prologue canaries all 512 physical PRAM halfwords; after the
original transfer, a second ARM fragment renders each lane directly
as the matching RGB555 Mode 3 pixel, with a black background. This
makes the external mGBA observable independent of the JVM's direct
reads in the earlier test. It proves visible 15-bit lanes, not a
hardware claim for bit 15, scanline timing or Android packaging.

Cases 0-2 execute the original multi-slot constructors with 64, 96 and
128 bytes and differing BG/OBJ destinations. Case 3 has no resource
constructor: ordinary byte, halfword and word writes exercise physical
mirrors, odd address align-down, byte replication, the BG/OBJ seam,
and the physical end of palette RAM. In particular an unaligned CPU
word store never spills into the next physical slot pair. All four
detached JVM images match mGBA and the independent expected RGB5 raster
at all 38,400 pixels (512 visible PRAM lanes, black remainder).

Case 4 deliberately changes the first constructor to transfer 64 bytes
starting at 0x050001e0. The original guest really writes across BG/OBJ
in mGBA, and its image matches the expected split. The detached
translator must not assign one resource owner to both banks, so it
fails closed at the first unmaterialized read, 0x08002240. These are
test artifacts only; no production path changes.
