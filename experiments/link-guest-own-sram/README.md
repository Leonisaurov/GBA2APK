# Guest-selected battery write after a verified Link exchange

Run `bash experiments/link-guest-own-sram/check.sh` with Node, Git,
JDK and GNU Arm binutils (`ARM_NONE_EABI_PREFIX` if needed).
One original 552-byte ARM fixture, normal no-cartridge Java,
no ROM in either JVM Game. The test observer is applied only to
a temporary copy of Game, to count every save bus write including
same-value stores. It does not change the runtime under test in
the checkout.

The guest polls actual SIO status/IF, reads its peer's first
committed offer and applies it to local inventory. Both see the
confirmation and leave battery untouched until explicitly pressing
in-game B. Each B writes exactly three real guest SRAM bytes
(inventory, saved round count and format marker) to **its own**
saved memory, one inventory 134 and the other 149, verified against
the full 64 KiB images. Prior B presses during BUSY produce no
write. A second valid but explicitly unsaved round changes only
live inventories (175/211). A cut during a third pending round,
including guest attempts to save around the cut, neither applies
the round nor changes either battery image or write count.

The host exports the two independently produced batteries into
private temporary files. Two new disconnected Game instances load
their respective files, and the translated guest reads its own
record on boot (134 and 149, round count 1), not the later volatile
inventory. These are illustrative independent SRAM writes and
readback, not a real game's trade rules, power-loss durability,
atomic multibyte media writes, Android or physical Link. All outputs
are deleted; no production source or game asset is included.
