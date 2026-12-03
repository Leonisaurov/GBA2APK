# SWI 0x12 and periodic VRAM aliases beyond the first mirror

```sh
bash experiments/swi12-vram-periodic-rhino/check.sh /local/babel.min.js /local/rhino.jar /local/mgba_libretro.so
```

This staging suite tests the periodic-mirror proposal. It uses original
ARM ROM fixtures; GNU ARM binutils can be set
with `ARM_NONE_EABI_PREFIX`. It runs direct LZ77 VRAM SWI 0x12 in mGBA,
compares the complete pinned Rhino/Node emission, then checks exact
detached JVM results for five positive cases and refusal before any
decompression write for the OAM crossing. The baseline expectation can
be checked by setting EXPECTED_ADMITTED=0 in the unpatched checkout. No DMA is used.

| Destination | Bytes decoded | First physical write | Logical R1 after decoding |
|---|---:|---|---|
| `06020000` | 2 | `06000000` | `06020002` |
| `06078042` | 3 | `06010042` | `06078045` |
| `06fe0062` | 2 | `06000062` | `06fe0064` |
| `0603fffe` | 2 | `06017ffe` | `06040000` |
| `06fffffe` | 2 | `06017ffe` | `07000000` |
| `06fffffe` | 4 | `06017ffe`, then OAM `07000000` (mGBA only) | `07000002` (mGBA only) |

The odd decoded length changes R1 by three but still writes just one
halfword. At the top of the VRAM bus, length two writes the final
VRAM halfword without changing OAM and returns the exclusive end
`07000000` in R1. The four-byte control actually crosses into OAM in
mGBA, but the periodic proposal rejects it without touching either
guest-initialized destination word. The Java probe observes the
canonical VRAM word and the first OAM word independently. Sources are
deleted before generated Java is exercised. This is mGBA HLE/JVM
evidence, not a physical hardware claim.
