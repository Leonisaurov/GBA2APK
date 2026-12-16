# Snek wall loss and restart holdout

Run `java/check-snek-detached.sh --wall Snek-v1.1.gba mgba_libretro.so`
with the author-published SHA-pinned cartridge and the pinned mGBA libretro core.
The build uses the empty profile, validates the generated classpath, deletes the
compilation cartridge and opens each Java run with an empty byte array.

Each runtime starts two games independently with the same fixed input schedule.
Both reach the top wall and return to a stopped game. With no more input, the
control stays stopped; with Start, the snake spawns at (22,11) and the first
normal movement is left to (21,11). The witness verifies phase order, not
identical frame timing. The cartridge is used only as compiler input and by
the reference core, and is not a project fixture.
