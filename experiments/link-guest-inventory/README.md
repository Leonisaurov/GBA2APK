# Translated guests apply a synthetic inventory exchange

Run `bash experiments/link-guest-inventory/check.sh`. Uses Node, JDK
and GNU ARM binutils (`ARM_NONE_EABI_PREFIX` if needed), one original
404-byte ARM fixture, one Java translation and one compilation. No
title ROM, Android device, emulator or protocol-specific game data.
The synthetic ROM is deleted before both Game instances execute.

The two guests write their Link SEND halves like the existing MMIO
host probe. This fixture starts the actual request via an in-game A
input (no PC injection). Its translated code polls BUSY/READY/SIO IF,
reads both committed receive slots, chooses the peer's number using
its hardware role, adds that number to synthetic inventory in EWRAM
and acknowledges the IF it consumed. The JVM host seeds offer numbers
49 and 34 but never writes the resulting inventory: both start at
100, then become 134 and 149 independently and exactly once.

Under the identical A input without a connection, neither inventory
changes. A separately interrupted in-flight round leaves both at
100, with a guest-written error marker and no confirmation. This is
guest-visible MMIO/IRQ polling and a semantic result in RAM, not a
rendered inventory, commercial game trade, guest interrupt handler,
timing certification or physical Wi-Fi/Bluetooth/USB test.
