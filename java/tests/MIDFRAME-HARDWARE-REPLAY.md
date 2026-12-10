# Mid-frame hardware replay (diagnostic only)

Run `bash java/check-midframe-hardware-replay.sh`. A synthetic ARM
guest is translated using the empty profile and no cartridge, then
the input ROM is removed. Outside an active `stepFrame` call, the
harness advances hardware to line 77, cycle 413, with Timer 0/FIFO
running and writes to work RAM and Mode 3 VRAM. It passes the
diagnostic state through the existing atomic `InstantSlots`
envelope, restores in a fresh Game, and restores repeatedly over a
Game that already took a different input branch.

For neutral and A-pressed branches respectively, replay matches
an unchanged oracle run in clock phase, queued nonzero PCM, full
VRAM and EWRAM contents, and final pixels. The two branches
separately change guest-written state and actually draw different
output. This is a quiescent partial hardware phase, not a
production Android save-state or a supported rewind API.

A second witness intentionally demonstrates the existing
diagnostic limit: capture inside `stepFrame` after 80 forced-blank
visible rows were sampled and the guest switched out of forced
blank. The uninterrupted image keeps those white rows; a fresh
diagnostic restore loses them because its working raster was
transient. The test reproduces that difference and stays opt-in; it
should change to a parity assertion if active-raster restore is
implemented. Exact visual save/rewind should remain at published
frame boundaries until the runtime can explicitly persist or
reject an in-progress renderer.

The same script also captures eight cycles before line 160, with a one-word
one-shot VBlank DMA3 into VRAM and Timer0 about to overflow into cascaded
Timer1. It stores the checkpoint in slot 2, compares the uninterrupted
run with a fresh Java process, and restores/replays again in that process.
A cycle before the edge, no transfer or IRQ is visible. At the edge the
word and both distinct IF bits appear. After acknowledgement and a
changed source word, the next timer period only raises Timer1 IRQ; DMA
remains disabled, so a duplicate transfer cannot hide behind the same
data. This is a pending-trigger checkpoint, not a snapshot inside a DMA
beat or an active renderer, and neither equivalent Android playback nor
interrupt-handler execution is claimed.

The opt-in `Headless.checkpointOutsideRaster` diagnostic adapter refuses
both capture and restore whenever called on the owner thread while
`Game.activeRaster` is non-null, before opening or replacing any file or
mutating Game. It deliberately rejects the whole active render, not merely
the demonstrated scanline; no attempt is made to reconstruct missing
visible samples. The fixture first commits a valid quiet checkpoint and
slot, attempts both operations during the observed line-80 transition,
then compares the exact final frame with an uninterrupted twin and checks
that both the checkpoint bytes and slot remain intact. Outside the render,
a restore still succeeds. The guard does not retroactively identify
legacy diagnostic snapshots captured inside a frame, nor is it wired into
Android, gameplay slots, or the normal battery save.
