# Cold owner-bound timed DMA replay witness

Run `bash experiments/timed-dma-cold-owner/check.sh` with Node and a local
JDK. This uses a one-block original detached program and removes the ROM
before compiling the runtime. It reads/writes normal in-memory Game
registers and RAM; an experiment-only reflective shell sets the private
clock/controller fields.

A fixture-only envelope holds the actual scheduler bytes, clock, two
RAM halfwords, IF and selected channel controller state. It accepts only
the two expected cuts of the original one-shot DMA2 RAM-to-RAM transfer.
It validates scheduler and controller agreement first, then creates a cold
Game and binds the runtime's Bus to that new owner. Neither the old Game
nor its Bus is consulted on restore. No general checkpoint API, normal
Headless path, Android, Link, live raster or extra device state is
supported. Do not use this format for game saves.

Both cuts compare continuous and cold runs: before READ both observe a
source mutation; after READ both use the latched word. Real guest IF,
destination RAM, published DMA cursors and enable state match, and
advancing the restored owner cannot change the old owner. Mismatched
channel/cycle and truncation reject before allocating a new Game.
