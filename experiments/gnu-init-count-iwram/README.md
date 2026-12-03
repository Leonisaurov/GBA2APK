# GNU counted constructors: live IWRAM produced by guest stores

Run `bash experiments/gnu-init-count-iwram/check.sh MGBACORE` with Node,
GNU ARM binutils and a local JDK. The original Thumb runner first writes
all table slots using real guest STR instructions with linker-relocated
callback literals, then executes an end-minus-start / 4 counted loop.
It loads each pointer with LDMIA and calls the BX veneer, compares
returned index and count, and returns through a real ARM caller.

Two separately linked originals are compared. Both initially write the
ordinary second callback to IWRAM. In the control, the final log is
0x127. In the intervention, callback one writes a different Thumb
pointer to slot two before returning; the result is 0x129. Both have
exactly two callbacks, final cursor 0x03001008 and caller marker 0x61.
The word just outside the interval points to a valid poison callback;
it is never invoked. The detached JVM additionally verifies the
final live IWRAM slot value. ELF symbols supply only the test's
expected slot value, never any compiler input or permission.

Both mGBA and ordinary detached Java complete F1. No optional CRT
feature or new gate participates; ROM is absent for Java compilation
and execution. This establishes the existing normal path for guest
stores, not coverage of opaque IWRAM created from an unrepresented
CRT ROM copy. Data and callback ownership cannot be inferred from
this fixture for those cases. No production, APK or hardware change.
