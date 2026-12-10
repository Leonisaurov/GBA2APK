# Thumb tail index induction evidence

`node experiments/dma-thumb-tail-induction/test.js` passes two relocated original
synthetic inputs, exhaustive checking of the 16 candidate index states, and
four negative layouts. The inspector uses actual Thumb instructions and
the existing translator. It checks three observed writers:
1. Startup sets r6=0, preserves it through the local loop and stores it
   at the tail location for the literal-backed queue.
2. Producer uses the same literal-backed queue and slot offset, reloads
   tail and stores (tail+1)&15. For any pre-state in [0,15], all byte
   lanes of its indexed record are within the first 192 bytes.
3. Drain zeroes tail at (incoming r0)+196. Incoming r0 being the same
   queue remains a separate obligation, not an input claim this tool trusts.

With entry dominated by startup, exact writer/alias closure, and exclusion
of alternate entries into the checked slices, each of the three transitions
preserves [0,15]. Exhaustive tests are of the induction step, not tests of
all IRQ/DMA entries. An unknown writer (including a hypothetical IRQ) can
set tail=17. The next indexed store uses 12*17=204, the used word, *before*
the producer masks the update to tail=2. So a mask at publication alone
doesn't protect the checked budget. Known local writers do not exclude
unresolved CPU/DMA aliases, re-entry, or invalidation of the spill slot.

Read-only optional audit:
`node experiments/dma-thumb-tail-induction/tail.js /path/to/author.gba 0x080001cc 0x08000adc 0x08000b9a`.
For the exact public ZamGBA Tilemap Collision SHA-256
f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92,
the local shape matched. Tail address 0x020000c4; local writes 0x080001e8,
0x08000b0e and 0x08000ba4; vulnerable-to-invalid-index store 0x08000ae8.
No ROM or raw data included, no runtime use or default change. This
does not grant the compiler power to emit a typed initializer.
