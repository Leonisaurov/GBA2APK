# Real decoder phase-A frontier, synthetic input only

Run `bash experiments/bounded-direct-frontier/check-real-frontier.sh` on
front-end 9dd08ba, with optional `ARM_NONE_EABI_PREFIX` and
`GBA2APK_CHECKOUT`. GNU ARM binutils assemble an original 308-byte ARM7TDMI
program. No proprietary input, Android compiler or runtime execution.
All binaries and generated source are temporary.

The experiment is a local Node adapter. When disabled it never installs
a module hook or creates a scheduler, so Java files and (if requested)
the audit match the normal CLI byte for byte. The opt-in adapter hooks
only the phase-A `drain` in memory. The ordinary `buildBlockTop`,
`visited`, `discarded`, block limit and frontier reporting are still
used. It ignores all new authorities: mode is ARM only, only the existing
reset entry is certified, dedup uses the ordinary mode-key, and a
promotion requires a decoded B/BL receipt whose encoded instruction
and target match. A BL continuation is only a potential return; the
adapter independently checks link bit and address +4. Prior-phase
work is not reprioritized, and the cap is based on room remaining
after it. With no audit (no receipts in this base) the experiment
exits before generating anything.

The fixed 16-block test admits two additional dispatch keys, drops
two others, and repeats deterministically. Those sets and their exact
source receipts are asserted by the script. This does not validate the
resulting game runtime or recommend changing the default.

Production integration, if separately approved/tested, should build
direct-edge receipts only when audit or a separate scheduler opt-in
needs them. Without the opt-in, dispatch to exactly the existing drain
before allocating any queue or trust map. Keep ISA keys, retries of
previously size-rejected supported blocks, and IRQ/relocation
reservations intact, and do not treat profile/callback/root guesses as
certified by this policy. Compare equal-cap admitted AND displaced
regions, and check cold/seek/restart behavior before considering any
allow-listed use. This demonstration neither tested nor made claims
about Apotris.
