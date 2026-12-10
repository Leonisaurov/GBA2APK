# Statically witnessed ARM R4 offset loads

The next ARMwrestler selector test enters block 0x08001184. A PC literal
at 0x0800118c loads address 0x080021ac. Instructions at 0x08001190 and
0x08001194 retain independent derived bases of literal−8 and literal−1.
An unconditional MOV at 0x0800119c publishes R4=2. The opcode e79000a4
then reads at (literal−1)+(R4 LSR 1); after CMP/conditional ORR (neither
changes R4), e7920104 reads at (literal−8)+(R4 LSL 2). Both touch the same
aligned word and neither uses writeback.

The matcher accepts only these opcodes, exact local R4 witness, matching
base derivation and aligned physical footprint. Both register identities
are guarded at runtime; alternate execution goes through the ordinary
bus (which cannot read unmaterialized detached cartridge data). This is
not a generic dynamic index or a ROM fallback. It publishes no other
cartridge bytes or branch destinations.

`JAVA_HOME=/path/to/jdk bash java/check-arm-derived-register-word.sh` is
a self-contained positive/negative regression. The synthetic second path
uses MOV R4,#3; it stays untranslated. Direct bus access to the neighbor
also remains denied. No APK or public-ROM execution in this check.
