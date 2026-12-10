# Multi-Pak serial-only prototype (host)

This keeps one stock Maker `mCore` per player. An mGBA SIO driver sends
cable-control events and the words the game writes to `SIOMLT_SEND`, not a
copy of cartridge SRAM, ROM, CPU or other live memory. A game can still
intentionally send its own game data, such as trade contents.

    MGBA_SOURCE=/pinned/maker/mgba MGBA_HOST=/host/static/build bash check.sh

Two native cores share private UNIX message sockets. The controlled MMIO test
checks all four baud clocks, exact last BUSY cycle, IDs, results (including
a legitimate 0xffff), IRQ enabled/disabled, stale reply denial, in-flight
cancellation and distinct SRAM bytes.

Pass the pinned Link fork source as an optional argument to run its
SHA-256-checked public CC0 continuous Multi-Pak fixture on both stock guest
CPUs. Both complete at least 12 transfers across all four baud clocks, without
data errors, dropped/duplicated IRQs or timeouts.

Set `GBA_LLVM` to the directory containing clang/lld/llvm-objcopy (such as
an Android NDK LLVM bin) to compile two distinct, authored ARMv4T roles. Each
boots once, advances 15 real emulated frames, plays four transfers, exits to
GPIO for four frames, re-enters without resetting, and plays four new transfers.
The test uses a fresh stream after mode exit, rejects a prior-session response,
and verifies the new cable results and local SRAM writes. The binaries only
exist in the test's temporary directory and use an emulator-only header.

All test traffic is bounded 8-byte envelopes (cable word, type, baud and
sequence); these experiments do not expose LAN, run a Player APK or establish
Android latency. See the [Direct Player wiring checklist](DIRECT-PLAYER-NEXT.md)
for the remaining scheduler, lifecycle, security and release gates.
