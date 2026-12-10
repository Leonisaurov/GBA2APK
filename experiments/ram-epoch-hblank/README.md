# Delayed executable IWRAM DMA publication (experiment only)

`bash experiments/ram-epoch-hblank/check.sh CLANG TRUSTED_MGBA` uses
the original Clang C donors, GNU ARM binutils (`ARM_NONE_EABI_PREFIX`),
Node-free Java/JDK and Python. All products stay in a disposable path.

The real synthetic ROM installs Thumb A normally, arms DMA3 HBlank for
Thumb B at the same address/mode, calls A while armed but before
the trigger, waits for enable to clear, then calls B. The mGBA F1
records show the pre-trigger call still returns 9 and the final call
returns 120. The ROM is then deleted. The detached JVM test runs the
real `TimedDma` scheduler and an experimental publication adapter.
The Java donor arithmetic is an independent semantic oracle, not a
generated body. Its clock numbers are scheduler-local (1-cycle mock
read/write latency), not measured mGBA bus timings.

The adapter distinguishes arm, trigger, first write, last write, and
architectural completion. Before the first destructive beat, A remains
valid. Starting at the first write, no image can dispatch; even at
the last beat B is unavailable. Only the exact completed event can
publish B. A wrong later lane or aliased competing write prevents
publication even when the callback fires. Cancel-before-first-write
preserves untouched A and does not publish B. Mode mismatch fails.

The production immediate experiment admits control 0x8000/0x8400 only
and installs inside its immediate DMA branch. The present timed Game
scheduler rejects ROM→IWRAM in its resident source/destination path,
and video admission is narrowly allowed only from already materialized
work RAM toward VBlank palette/VRAM. No delayed ROM→IWRAM proof path is
currently integrated. A production protocol needs to tie an immutable
installer descriptor to the *latched* DMA request and actual DMA
owner/activation, track committed lanes through cancellation/reset or
competing writes, and publish after matching architectural
completion/writeback, not simply an enable write or an unbound generic
callback. Hardware CPU bus-stall semantics are not inferred from
the synthetic mid-transfer dispatch guard test. No production code,
physical-device testing, general HBlank timing, or snapshots included.
