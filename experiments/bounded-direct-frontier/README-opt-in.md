# Optional phase-A direct-frontier reserve

CLI only: pass `--reserve-direct-frontier` with detached Java, a new
`--audit` JSON, and an explicit empty profile (only empty `seeds` and
`relocations`). The default cannot load or allocate the scheduler.
No Factory/Android configuration changes.

Only the `entry-and-proven-roots` invocation of `drain` is eligible,
after existing relocation, IRQ and callback reservations. The existing
GBA reset entry is ARM; an edge can promote a candidate only from an
emitted certified ancestor, and only if the mode-key and linked ARM
B/BL encoding match the actual audit receipt. A BL continuation
requires the link bit and exact +4 address; it remains a potential
return, not a claim that the callee returns. Thumb, mixed-ISA, indirect,
callback/table guesses and profile seeds get no new scheduling
authority. Ordinary discovery still uses its existing decoder and ISA
key. Fair attempts are at most 1/8 of the blocks remaining after
previous phases, capped at 32; no stage increases the admitted limit.

The audit distinguishes the actual reserved selections from remaining
pending keys. A pending key is not a counterfactual displacement.
For a measured comparison, run the same input and all the same options,
except opt-in OFF vs ON, save both Java outputs and audits, then run:

```sh
node experiments/bounded-direct-frontier/compare-dispatch-keys.js before-java before-audit.json after-java after-audit.json
```

For the linked ARM synthetic and an independent ARM-to-Thumb control,
set `BASELINE_CHECKOUT` to unchanged 5e6aa5d and run
`bash experiments/bounded-direct-frontier/check-optin-frontier.sh`
against the patched checkout (set `GBA2APK_CHECKOUT` if external).
Optional `ARM_NONE_EABI_PREFIX` identifies the toolchain. These tests
compare the exact default bytes with and without audit, reject unsafe
option combinations, and verify same-cap measured gains and
displacements. They do not execute Apotris, boot a game, or establish
the runtime safety of changing which paths get the last slots.
