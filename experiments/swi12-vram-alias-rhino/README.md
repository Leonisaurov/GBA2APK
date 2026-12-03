# Direct BIOS SWI 0x12 to mirrored VRAM

```sh
bash experiments/swi12-vram-alias-rhino/check.sh /local/babel.min.js /local/rhino.jar /local/mgba_libretro.so
```

Five original ARM fixtures compare the complete pinned JVM Rhino/Node
output byte-for-byte and independently perform BIOS LZ77 to VRAM in
mGBA. Before the candidate, stock rejected all five before decompression
(the memory canaries are guest-initialized). No DMA is involved. The
tests delete the input ROM before running generated Java.

| Logical address | Decoded length | mGBA write footprint |
|---|---:|---|
| `06018042` | 2 | One halfword at physical `06010042` |
| `06018042` | 3 | Same halfword; unmatched byte does not write |
| `0601fffe` | 2 | Last physical halfword at `06017ffe` |
| `0601fffe` | 3 | Last halfword only; logical R1 is `06020001` |
| `0601fffe` | 4 | Last halfword and first physical halfword at `06000000` |

`EXPECTED_ADMITTED` declares the required positive prefix; the
candidate enables the first three and refuses both logical wrap cases.
It deliberately recognizes only aligned static SWI 12 in the first
contiguous tail mirror; it is not permission to reinterpret other BIOS
services, admit odd destination pointers or cross a mapped segment.
Each admitted case must match mGBA's logical R0/R1, physical canaries,
and completion marker. The unmatched final byte of interior length 3
changes the logical end but does not cause a store. This is evidence
against mGBA HLE, not physical GBA BIOS or Android measurement.
