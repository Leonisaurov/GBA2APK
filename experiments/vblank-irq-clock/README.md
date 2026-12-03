# Shared VBlank IRQ clock observer, original synthetic cartridge only

Run `bash check.sh TRUSTED_MGBA_LIBRETRO SCRATCH_DIRECTORY` with a JDK,
GNU ARM binutils, Node and Python. The reference comparison used local
mGBA 0.10.5. The test assembles one 4-KiB guest and translates four
blocks; the JVM runs detached after the fixture ROM is removed. No
runtime changes, hooks or Android are needed.

The guest starts Timer0 at divide-by-64 and records Timer0 and VCOUNT
inside its own VBlank IRQ handler, using ordinary EWRAM. Both harnesses
read the same guest journal and align by IRQ ordinal, not by host frame.
Eight services were observed at VCOUNT160 in both runtimes. Both
advance 4389 timer ticks per event (280896 cycles); the measured host
frame offset is consistently one and the Timer0-reading offset is
consistently -2440 ticks. Because the start point depends on boot,
timer arm, and handler execution, this constant offset alone does
not identify which of those is responsible.

For a positive cadence-difference control, the same IRQ handler also
publishes a separate stream on alternate IRQs. The test checks this is
literally every second record of the main stream. Main versus alternate
cadence then gives 4389 vs 8778 ticks and phase differences 4389, 8778,
13167, 17556. This deliberately different *observed* cadence is not
evidence that either engine schedules VBlank differently.

The guest journal timestamps service, not the precise electrical VBlank
edge, and is not an arbitrary-title probe. Without changing a title, the
minimal next optional instrumentation needs timestamped event records
in normalized guest cycles: device VBlank edge/request, IRQ entry or
suppression/ack, wait/wake, and read or movement event, each with
event ordinal, frame, VCOUNT and PC where appropriate. The existing
Java block observer alone does not observe device edges and mGBA
frontend frame callbacks alone do not distinguish request from service.
No clock calibration or production timing change is proposed.
