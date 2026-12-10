# Scope of the two-Game Link host check

`bash java/check-link-game.sh` passed at compiler/runtime revision
`9b41723` with Node/JDK 21 in an isolated host process. It only
translates an original synthetic 2 KiB ARM fixture and deletes that
binary before either Game executes. It does not need an Android SDK,
an emulator, or a title ROM.

- **Beyond transport:** a translated guest halfword write loads SEND
  and another requests a round. The two Game instances exercise the
  real multiplayer protocol and expose both payload words (parent
  `0xca21`, child `0x7e19` in the initial exchange) in their GBA
  receive slots; the other slots stay empty. The test reads these
  via the Game bus, checks BUSY before completion, and verifies SIO
  IF only at the correct processing boundary. It does not run a
  guest IRQ handler. It also tests delay/fragmentation, stale state
  after disconnect, warm reconnect and fresh SRAM reload.
- **Guest-observable negative:** translated guest instructions poll
  the SIO error bit and write byte `0x2a` to a WRAM error marker.
  No received payload survives an interrupted round. This is an
  observable guest action but not a rendered result.
- **Not covered:** successful game logic consuming those receive
  words to update a player inventory, save or picture. Successful
  receive data is verified by host assertions at the guest-visible
  MMIO boundary; the positive synthetic program has no renderer or
  trade menu. The SRAM tests check isolation/reload, not a transferred
  item or saved multiplayer progress. TCP uses IPv4 loopback; memory,
  virtual Bluetooth and virtual USB-IP are host simulations, not
  physical Wi-Fi, Android Bluetooth, USB-C or cable negotiation.

The next stronger host test would have both translated programs
conditionally read the peer's exact receive slot after BUSY clears
(or via an actual guest handler) and show a deterministic changed
inventory/state and pixel. Compare a same-input control with the
transport cut before completion: the error marker should appear
without the successful state change. Keep hardware/platform status
separate from this guest-level proof.
