# Older-stock frame and SIO mode-exit control

Experimental desktop timing probe for upstream mGBA
`26b7884bc25a5933960f3cdcd98bac1ae14d42e2` only. Provide a clean checkout
and a trusted static host build from that revision (GBA and VFS enabled, no
optional external library dependencies); the source SHA is checked but the
runner does not verify library provenance. The ROM and the executable are
generated in a temporary directory and removed afterward.

```sh
MGBA_STOCK_SOURCE=/path/to/checkout MGBA_STOCK_BUILD=/path/to/static-build \
  ./check-direct-link-stock-frame-boundary.sh
```

The authored ARM fixture exits MULTI using an RCNT store and re-enters it
on alternating iterations. It uses stock event scheduling without adjusting
timers. The control requires both (1) VBlank incrementing the frame counter
in the same core step as an actual guest MULTI exit, and (2) a completed
frame with no simultaneous MULTI exit. This tests whether the timing
coincidence is possible, not whether Maker mishandles it. It does not use
Maker's exact pinned core, Link adapter, JNI, Android, radios, or a retail ROM.
