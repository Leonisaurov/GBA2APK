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
- 512 and 768: both transfer 16 bytes; only Java emits nonzero PCM.
- 1024 and 1280: mGBA still 16 bytes, Java 32 bytes, both nonzero PCM.
- 1536: both 32 bytes.

The script asserts the *current* difference deliberately, not physical GBA
parity. This does not yet explain the complete FIFO request/pop/service model
or verify Snek or Android; it supplies a transfer-vs-PCM counterexample for
changes to timer/DMA ordering. It never publishes or needs a game ROM.
