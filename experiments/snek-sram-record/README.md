# Public-author Snek v1.1 SRAM record persistence

Use frozen detached classes (the source asserts author receipt and
runtime no-cartridge). In an isolated temporary directory run:

    java -cp FROZEN/classes:FROZEN/gen Probe.java earned.sav control.sav produce
    java -cp FROZEN/classes:FROZEN/gen Probe.java earned.sav control.sav reopen

For a minimal JDK lacking release tables, replace the source launch
with -m jdk.compiler/com.sun.tools.javac.launcher.Main Probe.java.

The producer plays both new games normally. Only the branch that
goes right on the food row eats the tile F303, grows from four to five
by F311 and later earns score record 8 versus 4. Both return from a
collision. Each game writes complete ordinary 65,536-byte SRAM.
The first process exits. The second process initializes fresh Game
objects with only their corresponding saved bytes. Both start a brand
new four-segment board by F240 and display the differing record digit
in the HUD (six pixels at x202..204/y4..10). No save state or ROM input,
no Android activity/autosave or whole-game compatibility claim.
Temporary saves should be removed after use; none ship with the source.

The integrated `java/check-snek-detached.sh --record ROM CORE` checks both
directions. Two additional new stock sessions earn their own records (the
food route turns on coordinates, not Java frame indices). The stock core
writes 32 KiB. A fresh detached JVM passes the original files unchanged
to the explicit `Game.importSram32` API, then starts new boards with the
two different records. The method fills the unavailable upper half
with erased bytes only when the compilation uses the legacy 64 KiB
SRAM binding. It rejects Flash, EEPROM, wrong sizes and populated
saves. Ordinary battery recovery stays strict and Android does not
expose this method as an import button.
