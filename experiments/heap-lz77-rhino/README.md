# Actual staged Factory compiler: heap LZ77

```sh
bash experiments/heap-lz77-rhino/check.sh /trusted/babel.js /trusted/rhino.jar
```

The driver verifies the Factory pins and runs the complete staged recompiler
in Rhino (-1, ES6) with an instrumented Java ROM/files bridge, against the
ordinary detached arguments supplied by Factory's own shim. It compares
all emitted Java bytes against CLI Node for direct and queued matching
owners, malformed first back-reference and a severed source producer.

The input buffers are generated from repository-owned synthetic fixtures.
After deleting those buffers, the JVM runs the Rhino-emitted Java through
the normal Game runtime. Positive assets cover overlapping distances 1
and 3, destination limits, null allocation, scoped headers, and both
write canaries. The negative assets must not grant their rejected source.

## First unsupported size

The same direct caller with one literal output byte is a known gap:
attached project's BIOS implementation expands a single byte and writes
both canaries unchanged; the ordinary detached compiler with either engine
does not materialize it and the Rhino-emitted Java rejects before
writing any destination byte. The common decoder requires at least two
bytes even for byte-output WRAM mode. This is project-runtime evidence,
not independent hardware/BIOS validation. Before widening admission,
separate WRAM byte, VRAM halfword, and RLE rules and compare with an
independent reference. No production behavior is changed by this test.
