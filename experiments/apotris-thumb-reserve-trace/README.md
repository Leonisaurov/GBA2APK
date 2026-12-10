# Apotris: why the Thumb reserve does not reach the save-slot scan

Run the probe with Node and heap cap 750, pointing to local front-end
9686dce, the exact public Apotris 4.2.0 input, the historical
`apotris-save-frontier/probe.js` route JSON, and its corresponding
unflagged e26f062 Java-output directory from the 12,000-block run:

```sh
node --max-old-space-size=750 experiments/apotris-thumb-reserve-trace/probe.js \
  /path/to/checkout /path/to/public/Apotris.gba /path/to/old-frontier.json \
  /path/to/old-java /tmp/current-frontier.json
```

The instrumented module invokes the actual bounded scheduler, records
its first phase, and exits before Java emission. No gameplay, Android,
new seed, modified profile, or additional budget is involved. Counterfactual
`withTrustedOrigin` calls the actual edge qualification rule in observation
only; it does not alter the worklist.

Observed at the fixed budget: 0 reserved selections, 0 gained and 0
displaced mode-key entries compared with the historical output set.
Static recognition found 8 slot reads, no block emitted those reads,
and the linked Thumb BL from site 0802225e to key 08023a71 remained queued
at the cap, not visited, rejected, or decoded.

Trust stops at the first ARM continuation (0806ad94 -> 0806adcc). The
last source instruction, at 0806adc8, is predicated SVC 0x0B
(CpuSet), not just a harmless split in a straight-line block. Its
ordinary continuation has no auditDirect tag. The ARM literal veneer
later has an actual pc-derived receipt and qualifies as trust-only
with a certified predecessor, but its predecessor is not certified.
Four ordinary Thumb BL continuations also carry only potential return
evidence, outside this opt-in. The final BL has real encoded bits and
matches a direct receipt; it needs a certified caller origin to become
reservable. No stage should infer that authority from an odd pointer,
its tag, a raw continuation, or a known BIOS service number alone. A
future generic proof must establish the exact predicate/continuation
semantics and handle necessary potential BL returns separately.
