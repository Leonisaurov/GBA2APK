# Apotris 4.2.0: hold-slot regression in detached Java

Run `java/check-apotris-detached-restart.sh --hold APOTRIS_4_2_0.gba MGBA_LIBRETRO.so`.
Use the exact author-published cartridge and pinned stock mGBA build.
The launcher translates with the empty profile and ordinary 24,000-block
budget, removes the compilation input, and runs class files with an empty
cartridge argument. It does not use snapshots or battery saves.

Both independent routes begin with the same playable board. The first Hold
stores the current piece and advances the queue. A second press before
placement changes neither the stored piece nor the queue. Placing a piece
unlocks Hold; the next swap restores the stored Z without shifting the queue.
The neutral route never uses Hold and its slot stays empty.

The comparator checks 102 complete frames per route against stock in RGB555
outside the timer digits (phase aligned), and exact board/slot transitions at
four distinct checkpoints. This is a gameplay holdout, not evidence of timer
parity, Stats rendering, or Android behavior. No cartridge, generated code,
captures, or saves are stored in Git.

## Cold board-placement control

Use `--placement` with the same inputs to compare an active and a neutral
route from a cold translation. Each has 83 matched RGB555 frames outside
the timer. The active route checks a settled piece, the next piece's rotation,
and its subsequent placement and new spawn; the neutral control never
performs those moves. Neither route proves global clock parity or Android.
