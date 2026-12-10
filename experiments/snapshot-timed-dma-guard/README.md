# Opt-in checkpoint guard for experimental timed DMA

Run `bash experiments/snapshot-timed-dma-guard/check.sh` with Node and a JDK (optionally set `JAVA_HOME`). The test generates a one-block original program, emits and executes detached Java with no ROM present, and uses the actual Game and Headless checkpoint codec. No Android or game compatibility is tested.

On the Game owner thread, callers can explicitly use `Headless.checkpointWithoutTimedDma(g,path,write)`. It rejects experimental timed DMA in either direction, even when idle, before looking at the path or changing Game. It also uses the pre-existing active-raster guard. It does not serialize DMA, drain it early, or change the old API/schema/CLI. It is not Android save-state support and does not claim that every other unsupported state is handled. A future codec would need to persist a versioned scheduler/controller snapshot, not the Java callback object.

Tests compare baseline bytes with the normal checkpoint and restore the baseline. The opt-in tests cover idle, activation queued, and a read whose destination write is pending. Checkpoint refusal leaves an existing file, absent path, scheduler, destination, IRQ and control unchanged. The two pending cases then continue; changing the source distinguishes a read already latched from a not-yet-performed read.
