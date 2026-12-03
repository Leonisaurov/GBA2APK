# Decoded Thumb DMA queue role experiment

`node experiments/dma-thumb-role-proof/test.js` verifies original machine-code
fixtures against the checkout's actual Thumb instruction translator. No ROM
asset is required. Entry hints select offsets to inspect, they are not trusted
annotations: the matching loop examines the actual instruction words with PC
relative literal decoding and exact control and memory effects. A matched body
is reported only as evidence. Neither the verifier nor the fixture install a
typed initializer or change Java output.

The supported idiom holds both cursors modulo a power-of-two capacity. It reads
count, performs an unsigned full guard or a nonempty guard, computes an exact
12-byte stride and observes the order of record access, DMA3 SAD/DAD/CNT, and
counter publication. The record control is a packed u32 in this fixture; the
observed Zig title instead uses separate 16/8-bit lanes, and this exact body
recognizer must refuse it, not silently infer equivalence.

This is not an initializer grant, a runtime execution test, nor a proof of
the complete CFG. Before lifting any actual initializer we still need
compiler-derived roots and dominance, no hidden alternate entry/IRQ paths, a
checked budget rule from the actual producer, and complete exclusion of
aliasing writes including destination/extent of DMA. The checked paired bodies
do not supply those facts. The previous typed verifier's abstract events
therefore cannot be populated as if this were end-to-end evidence.
