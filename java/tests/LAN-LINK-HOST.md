# Host-only LAN verification

`bash java/check-lan-discovery.sh` exercises three distinct layers:

* Canonical discovery IDs, on-link private IPv4 and malformed/off-link
  rejection are policy tests. The Android source separately filters for
  Wi-Fi, invalidates a resolved endpoint when its matching offer is
  lost, and checks offer/network again around a network-bound connect.
* The admission test uses two local sockets for explicit consent,
  a whole-frame deadline, a silent peer, canceling a pending accept,
  rejecting late confirmation and idempotent close.
* The round-loss test admits two actual local TCP endpoints, latches
  a multiplayer request on the child while deferring parent polling,
  advances an injected clock to the deadline with TCP intact, and
  verifies that no late reply can commit. Closing the parent's mailbox
  then aborts the child's pending round with a single IRQ. A fresh
  admitted pair on the same serial ports commits fresh words only.

There is no USB, emulator, or phone in these tests. They do not test
Android's real NSD service discovery, multicast delivery, which network
Android binds at runtime, or physical Wi-Fi. Loopback is deliberately
not an admitted production LAN address; it tests transport after
separately verified discovery policy rather than bypassing that policy
in production.
