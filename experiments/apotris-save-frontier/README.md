# Apotris save-slot target at the 12,000-block frontier

Use exact public Apotris 4.2.0 and front-end e26f062. Run once, with
temporary paths outside source directories:

```sh
node --max-old-space-size=750 experiments/apotris-save-frontier/probe.js /path/to/Apotris.gba /tmp/apotris-frontier.json
node experiments/apotris-save-frontier/verify.js /path/to/Apotris.gba /tmp/apotris-frontier.json
```

The Node adapter adds two diagnostic hooks to an in-memory copy of the
compiler module and exits immediately after its unchanged phase-A queue
drain. It keeps the production 12,000-block limit, ordinary empty profile
and audit receipts. The placeholder Java and ordinary audit names are not
written; only the specified diagnostic JSON is produced. No game runs.

Observed: the 12,000-block budget exhausted in `entry-and-proven-roots`.
Block Thumb key 08022241 was emitted and its BL at 0802225e added Thumb
key 08023a71 to the queue. The key had zero attempted decodes, was not
visited, and was not discarded. That is a known direct successor starved
at this limit, not a missing profile seed or an opcode rejection. A
shortest path in the emitted successor graph reaches the origin from
0806ad94 in 11 arcs. The independent verifier checks the linked
instructions and the ARM literal-to-Thumb veneer, and separates four
encoded BL continuation sites from unconditional execution. These sit
on a statically possible route conditional on the calls returning; no
runtime trace or guarantee of reaching the save scan is claimed.

The first unavailable block starts at physical 08023a70, one prefix
before its branch to 08023a7c and first load at 08023a80. Other queued
paths exist: this explains why the eight already recognized load sites
weren't reached along this route at this exact cap, not which game
failure is first or what another budget or profile would emit.
