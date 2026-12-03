# C 2048 v1.01: no-op, two fusions and spawn

Run `bash check.sh JDK_BIN FROZEN_CLASSES:RESOURCES MGBA_0_10_5_CORE AUTHOR_ROM SCRATCH_DIRECTORY`
here. This is the official C release, not Zig. Use the pinned detached
385-block classes with the exact guarded Mode 3 displacement consumer
(`eee08b2`, local twin `f84bd11`). Only the small Java probe is compiled;
the author's ROM is supplied separately and only used by local mGBA.
The reference reader is specific to the local mGBA 0.10.5 save-state
layout; no reference state is persisted.

Zero-based input indices: Start 31 (JVM) or 40 (reference, for initial
seed alignment), Left 80, Up 110, Up 145, optional Up 171, Left 197,
Left 223. The control sends no input at 171. At F171 all tiles are
already on the top row. Sending Up again leaves all sixteen cells and
the PRNG state untouched at F197, equal to the neutral control. At
F223 the next accepted Left merges two 2 tiles and adds one new 2.
At F249 the next Left merges the two 4 tiles into 8 and adds one 2.
The independent pure line model calculates the result before spawn
and checks the only extra tile and PRNG advancement. The full board
and PRNG state agree at five checkpoints between both branches and
both engines.

This is a short controlled gameplay branch, not all randomness,
game-over, duration, graphics or Android coverage. No ROM or save
data is part of the test.

Frozen binary identities for the verified run: ROM SHA-256
`a8b7179c6ec9d43d985f845ad8b2b542563712139b313649eb66d1b7d9914730`;
`Program.class` SHA-256
`790749da55213d475d3ab598b4a993a2b71ebab0203e9c023deffc301fa2b486`;
`Game.class` SHA-256
`4efdbb9f014e46edb2d10a6e0bdc5ea9dafccc6fec9e59ffa29748f794212a91`.
The verifier independently rejects RNG advancement during the no-op, a
missing spawn, an extra spawn and the wrong second merge, even when all
four traces are altered identically. It also rejects unilateral oracle
disagreement. This check does not compare the screen.
