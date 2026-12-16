# Driverless serial data-bank differential
Run `node tools/tests/detached-sio-data-bank-modes.js CORE` with the clean
mGBA 0.10.5 libretro core (commit `26b7884bc25a5933960f3cdcd98bac1ae14d42e2`)
and a host JDK. The harness builds its guest, never ships a cartridge, and
deletes the temporary cart before translated Java starts.

ARM and Thumb guests at two code/register layouts perform 128 mixed-width
writes. They read both shared data words covering SIOMULTI0–3, individual
high-bank halfwords and odd bytes, SEND, SIOCNT, and IF. Across driverless
normal 8/32-bit, multiplayer, UART, GPIO and JoyBus mode selections, all 1,104
observations other than the explicit control-register gap agree. No attached
driver, transfers, external pin transitions or timing are claimed.

Stock uses the guest latch in `GBAIOWrite8` (`memory.io`) to compose the
unwritten byte; readback instead uses the serial status in `GBAIORead`
(`sio.siocnt`). Writing multiplayer control `0x6003` reads back `0x600f`.
Changing only the high byte to `0x30` then gives `0x3003` in stock, versus
`0x300f` in Java: the driverless Java path merges the old computed status.
These 48 exact deltas stay confined to SIOCNT; the data bank, SEND and IF agree.
The following full halfword write replaces the shadowed state in both models.
This is a reference discrepancy, not independent hardware behavior.
`SIO_EXPECT_REPAIRED=1` makes the harness require full parity and fails on the
current tree. No runtime state representation is changed.
