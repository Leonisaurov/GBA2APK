# When the holdout shows gameplay, and when it does not

Run `python3 experiments/playability-gate/check.py`. This reads the
checked-in public evidence matrix and runs policy counterexamples only.
It does not run a game, rebuild any artifact or import game data.

**Cycle verified** requires all seven exact predicates on the same
known artifact and route: (1) a published gameplay frame; (2) normal
entry to gameplay; (3) a semantic outcome from guest input; (4) a
matched negative control; (5) a terminal event or level objective;
(6) normal restart/re-entry; and (7) observed gameplay after it.
Apotris and Snek meet this within their tested routes and pinned
revisions. ZenF's Continue and cursor interaction do not prove the
terminal/re-entry/play-again chain. The separately pinned
[2048 C replay](../c2048-noop-spawn/README.md) verifies normal entry,
a no-op control, two merges, spawn, score and three complete frames in
both branches, not a terminal/re-entry sequence. Do not transfer that
status to 2048 Zig. The Celeste Classic, Double Maze and 2048 Zig
bounded diagnostics compiled but stopped before F1: they are not
playable in those probes. Those negatives are not HEAD-wide claims.

**Complete declared scope** additionally requires evidence for all
five domains: required routes/modes in a stated inventory; the entire
progression or intended endless rules; mechanics plus rare-state
controls; applicable save/Continue behavior (or an explicit checked
not-applicable contract); and the declared reference oracles and
limits. None of these titles carries that status. A synthetic
truth-table positive is tested by dropping each criterion, but it is
not a receipt for a title. A compile, F1, extra frames, one control,
or one loop never stands in for missing checks.

This report policy is separate from manifests that bind a test to a
specific class/runtime bundle and separate from Android integration.
It never marks a title compatible on every release, nor derives a
phone/APK claim from a host test. Update the pinned case and the exact
scoped evidence together before changing a classification.
