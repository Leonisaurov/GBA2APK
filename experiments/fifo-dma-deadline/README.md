# Timer-driven DMA1/FIFO A deadline witness

Run `experiments/fifo-dma-deadline/check.sh /path/to/mgba_libretro.so`.
Requires trusted mGBA libretro **0.10.5**, ARM GNU binutils, Bash, Python 3,
Node.js and Java 8-targeting javac. The oracle pins the mGBA version and
serialized state layout before reading the DMA1 source cursor. A Java word
observer independently measures IWRAM source reads; audio capture is a second
signal, not a substitute for counting transfers.

The 2 KiB synthetic program arms DMA1 with control 0xB640 (repeat FIFO A),
writes no FIFO data directly, and enables fast Timer0 for a bounded window.
Timer2 independently measures elapsed guest cycles. Source words in IWRAM are
the only way the fixture can produce nonzero audio. Both engines enter at
VCOUNT 32, and late poll samples are printed rather than assumed exact.

- Requested Timer2 horizons 128 and 480: no transfer or nonzero PCM.
- 512 and 768: both transfer 16 bytes; both remain silent.
- 1024 and 1280: both still 16 bytes; both produce their first nonzero PCM.
- 1536: both 32 bytes.

Also run `experiments/fifo-dma-deadline/check-widths.sh CORE` for exact queue
and promoted-shifter comparisons. One halfword write enqueues a word with the
other half of the register latch; two halfword transactions remain distinct
from one word transaction. The four- and five-word preload controls test that
the request threshold uses queued words *before* promoting the next word
into the shifter, rather than counting pending bytes.

Both scripts use synthetic ROMs only. They do not prove physical hardware,
Android, Snek, complete FIFO overflow/reset semantics, exact PCM magnitude, or
DMA bus-arbitration cycles. Same-overflow DMA delivery is ordered after the
sample but still not delayed to model bus service time.

The JVM-only test checkpoint schema is now version 3: eight queued words per
channel, plus the promoted word and remaining bytes. The deadline test resumes
mid-word and rejects a version-2 envelope before restoring anything. This
does not change the cartridge battery save or Android's ordinary .sav format.
