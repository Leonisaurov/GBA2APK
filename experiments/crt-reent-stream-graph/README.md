# Original CRT reentrancy and mutable stdio graph witness

```sh
bash experiments/crt-reent-stream-graph/check.sh /trusted/mgba_libretro.so
```

This original Thumb guest runs an explicit zeroing loop over an exact
three-stream window and a separate copy into canonical IWRAM. A getter
reads the top-level pointer. A caller checks and updates a context's
errno, and another caller follows the three ordered pointer fields.
The latter proves each stream's index is 0–2, reads a halfword descriptor
at +14 and a halfword flag at +12, and rejects a mismatch. A separate
writer installs the two flag states and each fd, with verified count
three and stride 120. The initially dirty flag becomes zero by the
executed clear, not by reading storage as implicitly zero.

The fixture checker anchors machine evidence with its ELF labels.
Regeneration would cover the getter's pointer, the zero errno field
(which has its own consumer and writer evidence), and three stream
pointer fields from the separately owned stream window. The BSS clear
and runtime flag/fd writer are kept as execution, not modeled as
copied ROM data. Neither adjacent word receives ownership, even if
its value happens to be zero or -1. Seventeen mutations prove
rejection of interior/past-end/aliased pointers, changed discriminator
and stride, and incomplete initialization. mGBA checks the cold flag,
the runtime transitions of all three streams and both canaries.

The source-level precedent is Newlib's
[`impure.c`](https://raw.githubusercontent.com/devkitPro/newlib/master/newlib/libc/reent/impure.c)
and
[`sys/reent.h`](https://raw.githubusercontent.com/devkitPro/newlib/master/newlib/libc/include/sys/reent.h).
Those declarations don't prove a particular build's full `_reent` or
`FILE` layouts. No production discovery, generic blob copy, existing
game ROM, or generated game resource is included.
