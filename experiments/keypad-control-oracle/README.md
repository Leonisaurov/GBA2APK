# KEYCNT interrupt latch ordering witness

From this directory run `bash check.sh` with `ARM_PREFIX` pointing to the
GNU arm-none-eabi executable prefix and `MGBA_CORE` pointing to a trusted
mGBA 0.10.5 libretro core. The script checks 96 transferred halfword
observations over eight authored cartridges: ARM/Thumb, two entry
locations and externally held A/B. Generated Java runs with no ROM.
Each guest sample records KEYCNT and the keypad interrupt bit immediately
after acknowledging IF and changing KEYCNT; IME remains off.

All KEYINPUT and KEYCNT readbacks agree. The IRQ bit differs in three of
the twelve steps per cartridge: changing OR to AND with the same key
already held, re-enabling the same AND selection, and zero-selection
AND after a mismatch. Repeated OR/AND, a nonmatching mask, different
mask selection and the disabled register are controls. The baseline
check verifies both observed sequences, not parity. This is an emulator
comparison, not a determination of empty-AND behavior on physical GBA
or grounds to change Stop or other asynchronous keypad behavior.
