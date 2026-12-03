# Deferred typed tile DMA, runtime receipt probe

Run `bash experiments/queued-tile-receipt-runtime/check.sh` with
Node and a JDK. A one-block original is translated and removed before
the JVM build. The probe executes the real Game write methods and DMA3,
without an emulator, cartridge data, or a guessed compiled ingress.
The companion compiler test must separately verify the caller LR and
exact publish / consume sites and prove the selected asset does not
overlap its pointer table.

Both canonical WRAM layouts publish two complete 12-byte queue rows at
different times; the second proven append keeps the first valid. No
transfer occurs until the original DMA3 immediate count/control word.
Each valid row transfers exactly its proved byte count and updates normal DMA
cursors / enable / IF. The test-only Program has two scoped text bytes;
a live tile overlay supersedes a byte of that text and typed backing,
while existing text padding and untouched backing retain precedence.
Canaries and an ordinary uncovered ROM read are checked. The observer
sees the original SAD/DAD reads and CNT write, no extra guard reads; a reentrant use
cannot consume the same active proof.

Identical normal and mirror writes, partial and padding writes, count
reset/reuse, wrong mode, normal battery replacement and same-valued
verified checkpoint restore revoke. Fresh restore has no receipt,
and Headless changes no checkpoint schema. Refusal of malformed
payload / count / cursor / SAD-DAD does not spend a still-valid
receipt; the emitted caller must use its original fallback on a miss.
This test does not implement the source scanner or prove title-specific
publication or runtime route, async hardware timing, Android or Link.

Three scoped resource lengths only: 1536, 128 and 576 bytes, derived
from the live row receipt, not from a caller's array length. Both queue
orders and both WRAM layouts are tested. Each mixed queue contains three
rows sharing one source pointer but targeting separate VRAM spans.
The original halfword controls are 0x80000300, 0x80000040 and
0x80000120, respectively. Unsupported producer lengths, cross-length
controls with the same source, extra or missing bytes, and changed
count or width leave prior receipts untouched and generate no bus traffic.
