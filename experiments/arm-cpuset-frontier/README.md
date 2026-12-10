# ARM predicated CpuSet continuation (optional receipt)

This is a detached CLI experiment only. Add
`--reserve-direct-frontier-cpuset` to `--reserve-direct-frontier`;
the previous detached Java, empty profile, and audit requirements
still apply. It is separate from the optional Thumb-direct extension.

A receipt is only considered for an actual emitted ARM source ending
in CMP R0,#0 and SVCNE CpuSet, and its existing mode-preserving +4
successor. It admits either a statically known false predicate or an
ordinary, aligned, disjoint EWRAM word copy (1–16 words) with every
source word initialized explicitly by preceding canonical writes in
the same audited block. It checks constant producers and rejects
unrecognized instructions, addresses and control bits. This is a
possible continuation, not a guarantee that handlers always return.
It transfers provenance only after the ordinary decoder considers the
existing edge and never spends a reservation slot on that edge. It
does not modify the SVC, copy, RAM observer, Java backend, or BIOS.

Run `check-cpuset.sh` with `BASELINE_CHECKOUT` for unchanged 9686dce,
optionally `GBA2APK_CHECKOUT` and `ARM_NONE_EABI_PREFIX`. At the same
24-block cap, the fixture's positive ARM-to-Thumb route gains two
dispatch keys and displaces two others. Detached JVM checks prove the
false predicate does not copy, the taken call retains exactly four
ordered observed read/write pairs, and both write the Thumb marker 99.
A missing fourth source word and a taken SoftReset both fail closed.
The prior opt-ins, without this option, emit byte-identical output.

`inspect-public-apotris.js` optionally inventories the exact public
Apotris ROM with no compile or run. Its startup SVC reads an
eight-entry CRT table from ROM through LDMIA; four entries copy/fill
nonempty regions, the others have zero count, and a final zero-source
entry terminates. The initial and later iterations do not use either
synthetic receipt. One partial CRT row has only 558 of 631 words
classified. Proving that real loop needs independent pointer/iteration
provenance, supported ownership for every active copy/fill, and both
taken and terminal paths. A zero sentinel does not prove the earlier
transfers or any subsequently required Thumb return. No Apotris run
or scheduling improvement is claimed.
