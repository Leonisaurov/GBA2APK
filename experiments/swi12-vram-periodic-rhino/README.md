# SWI 0x12 and periodic VRAM aliases beyond the first mirror

```sh
bash experiments/swi12-vram-periodic-rhino/check.sh /local/babel.min.js /local/rhino.jar /local/mgba_libretro.so
```

This test-only staging lane starts after the experimental first tail-mirror
candidate. It uses original ARM ROM fixtures; GNU ARM binutils can be set
with `ARM_NONE_EABI_PREFIX`. It runs direct LZ77 VRAM SWI 0x12 in mGBA,
compares the complete pinned Rhino/Node emission, and proves detached
refusal before any decompression write. Separately, the same Game bus
can read and write the exact addresses in detached Java. No DMA is used.

| Destination | Bytes decoded | First physical write | Logical R1 after decoding |
|---|---:|---|---|
| `06020000` | 2 | `06000000` | `06020002` |
| `06078042` | 3 | `06010042` | `06078045` |
| `06fe0062` | 2 | `06000062` | `06fe0064` |
| `0603fffe` | 2 | `06017ffe` | `06040000` |

The odd decoded length changes R1 by three but still writes just one
halfword. The final case ends exactly at the next period, but makes
no write there. The output region and adjacent word are checked.

A conservative next candidate would preserve logical source/destination
and restrict the static aligned SWI 12 proof to a single contiguous
physical span. Require the logical destination in bus region `0x06`;
with `off = dest & 0x1ffff`, require the entire logical decoded length
to fit before the segment end (`0x18000` if `off < 0x18000`, else
`0x20000`). The runtime helper must apply the same interval and
validate the emitted halfword byte count before writing. No source or
runtime guard relaxation is justified here; no cross-segment cursor,
end-of-bus one-past, odd destination, or other BIOS service proof is
claimed. This is mGBA HLE/JVM evidence, not physical hardware validation.
