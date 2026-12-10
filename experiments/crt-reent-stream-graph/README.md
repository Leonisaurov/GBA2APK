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

## Separate pointer identity proof (no ABI claim)

The augmented witness follows the getter and stores to its mutable
errno field, then observes the write through an independently loaded
absolute address. The identity checker binds both ways to reach that
word to the named context-start record inside the exact canonical CRT
copy. Returning through the getter twice is explicitly rejected as
dependent evidence. Alias, interior, cycle, escape, clipped target,
and simultaneous movement of both anchors to a neighboring word are
also rejected. In this narrower proof the only admitted initializer
would be the top-level pointer; corrupting all three stream links and
changing the neighboring word does not expand or affect that proof.

This checker intentionally needs fixture metadata for the object start
and a real independent observer path. A binary in which only the
getter and consumers downstream of the getter know the pointer lacks
this witness. In such a binary, a source-symbol/relocation map for the
exact linked release, or a constructor/observer at the target address
that is demonstrably independent of the getter, is needed before
admitting the pointer. Nothing here enables a production option.
