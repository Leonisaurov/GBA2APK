# Snek v1.1 KEYINPUT timing observation

Same frozen detached revision and local author fixture as
`../snek-simultaneous-directions`. See `check.sh` usage. No game contents
or translated classes in this patch. Linux host only, with the local
mGBA 0.10.5 libretro core exposing/preempting GBALoad8; references to
internal block/PC locations are scoped to this exact fixture.

JVM applies `Game.keys(mask)` before `stepLogicFrame`; it sets ten
active-low bits and does not advance the clock. At entry to the
translated movement block, a test-only block observer reads current
KEYINPUT and cycle. The generated block has an early gating branch
before its byte read; in this recorded window, each observed block
entry corresponds to a movement event. This is still a block-level proxy
rather than a direct Java observation at the bus read. mGBA is observed
on the actual GBALoad8 of KEYINPUT filtering for the movement PC;
other KEYINPUT reads occur and are intentionally not treated as turns.

For Up+Left released at input index 250, JVM moves F231/F239/F247/F255
with movement block inputs held/held/held/neutral. mGBA moves
F239/F247/F255/F263 with actual direction reads held/held/neutral/neutral.
The differing fourth direction does not require a difference in the
simultaneous-key policy.

The neutral counterpart matches all 15 movement coordinates. The board
opens only one frame later in mGBA, but the first move is eight frames
later. Subsequent neutral movement offsets are 8, 8, 8, 8, 8, 9, 9, 9,
10, 10, 10, 11, 11, 11, 11. Thus neither a constant phase since boot
nor a fixed eight-frame correction explains the full observed window.
The instrumentation does not locate the clock root cause. To do that,
compare input sample PC and guest cycles alongside VBlank entry/IRQ
request/service, wait/wake and game movement-counter updates with
observational, non-mutating hooks in both runtimes. Do not change the
global frame clock based on this title.
