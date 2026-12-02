# Emitted scoped Thumb entry experiment

Run `bash experiments/scoped-aot-emitted/check.sh [checkout]` with Node and a JDK. Set
`NODE_CMD`, `JAVA_CMD`, or `JAVAC_CMD` if needed. The check assembles original
synthetic bytes, generates detached Java, deletes the synthetic cartridge,
and compiles two tiny variants in temporary directories.

The fixture has a proved synthetic scheduling edge, two private Thumb
blocks, an ordinary BL callee with a store, and a guest-installed keypad IRQ
whose pending request interrupts between the callee's effect and epilogue.
It asserts exact modeled cycle boundaries against the freely dispatched
baseline, preserved effects and canaries, and rejection of direct private
entry/continuation, a wrong slot, a skipped epilogue, wrong SP/LR and a
non-caller IRQ mode.

The post-generation weave is intentionally fixture-only. It shape-checks
the emitted Java, removes both private keys from the ordinary switch, adds
a private switch to the generated class, and routes normal `Program.run`
through the experiment. The baseline adds only the unused private-switch
method for linkage; its `Program.run` and public dispatcher stay unmodified.
A host-side permit connects the known synthetic trace edges. The real
unaltered `Game` still provides scheduling and saves/restores IRQ context.
No commercial input or generated product artifact is required.

Passing proves one bounded emitted-code call/return example, not correctness
of a general callback-discovery rule or a route in a game. The experiment
does not establish external nested call closure, how to guard dynamic
side effects, restore authorization across snapshots/resets, private
checkpoint lookup, or protection against other entries into an ordinary
callee. It does not change production, recognize arbitrary callback sites,
or calibrate cycle counts to hardware.
