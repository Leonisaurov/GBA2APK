# Factory Rhino: typed WRAM LZ77 into queued VRAM DMA

From a checkout containing the earlier pinned Rhino compiler adapter:
```sh
bash experiments/factory-queued-dma/check.sh /local/babel.min.js /local/rhino.jar
```
The runner hash-verifies the pinned Factory dependencies and compares
every emitted Java file with the Node CLI. No game data is used. A
fixture-only Thumb consumer based on an existing synthetic parent queues
four immediate DMA3 words from the allocator result to a distinct VRAM
region, only when its queue-enable byte equals one. It uses an original
16-byte resource. The runnable Java probe opens no ROM; the runner
deletes every temporary .gba before compiling and running the probe.

* Flag 1: exact EWRAM expansion and 16 exact VRAM bytes.
* Flags 0 and 2: valid EWRAM expansion, no VRAM transfer.
  The flags qualify the guest DMA consumer, not the static RAM asset;
  a disabled runtime upload does not invalidate a provable WRAM resource.
* Dynamic allocator returning the VRAM destination itself, or an EWRAM
  mirror, fails before mutating either target.
* Static source changed to the allocated RAM address, or a queue
  argument setup mutated outside the accepted backward slice: staged
  compiler does not emit the corresponding typed asset. These cases
  verify admission, not runnable guest semantics.
* Both target canaries stay exact; typed expansion exposes no encoded
  compressed-source reads outside the known consumer.

The Rhino adapter exercises the staged compiler on a JVM without the
Android-specific Factory UI. This is not a timing, save-restore, mGBA,
Android hardware, HBlank/VBlank, or arbitrary allocator/queue proof.
There is no production change.
