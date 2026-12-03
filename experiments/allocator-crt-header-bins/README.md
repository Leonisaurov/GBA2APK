# Allocator startup: mutable header and independent recurrence

```sh
bash experiments/allocator-crt-header-bins/check.sh /trusted/mgba_libretro.so
```

One original Thumb guest executes two explicit CRT word-copy transfers.
The first owns an eight-byte mutable allocator header. The initially
negative-one heap-base sentinel is recognized by its word load and
`+1 == 0` branch. The writer checks an aligned canonical EWRAM pointer,
then only installs it on the sentinel path. A mirrored address is
refused and a second non-mirrored write cannot replace the now-initial
heap. The adjacent threshold is independently read by an unsigned
less-than comparator; its reset writer constructs `128 << 10`.
The tested pair below and at the limit selects opposite branches.

The second transfer owns a separate 258-word bin record. The guest
checks both initial zeros, both words of every pair, all 256 iterative
link values, and the leading/trailing neighboring canaries. The static
checker validates both copy tuples and machine-level consumers using
the fixture ELF names as anchors. Corrupting the header proof keeps
the bins proof intact; corrupting or truncating bins leaves the header
proof intact. The runner asserts 17 such controls.

The original fixture establishes a proof target, not general Newlib
support. It neither asserts symbol names or data from any particular
game nor implements a compiler scan, library pattern, or runtime
fallback. mGBA HLE observes the fixture, not a real device. No formation
or serialization of unknown ROM contents is licensed.
