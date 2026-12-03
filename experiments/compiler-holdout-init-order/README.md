# Independent compiler holdout: startup callback order and return

Run `bash experiments/compiler-holdout-init-order/check.sh ARM_GCC CLANG MGBACORE`
with Node, local GNU ARM binutils and JDK. The linker builds original
ELFs with two callbacks in preinit, two in init. The ARM caller enters
the same C Thumb walker compiled separately by GCC and Clang. Each
callback encodes its invocation in RAM; each loop must return before
the walker publishes its phase marker; the ARM caller publishes the
final marker only after the walker itself returns.

Seen with GCC 14.2.1 and Clang 19.1.7, mGBA completes both original
programs in one reference frame with exact ordered markers. The
detached JVM currently refuses the first table word for both, with zero
callbacks or phase markers reached. The special init-array catalog
reports zero sites/banks/targets; generic pointer discovery can emit
entry blocks without proving the consuming loop or activation.

GCC uses `LDMIA r5!,{r3}`/BL/BX r3 and a carry-clear entry whose exit is
fall-through; Clang uses `LDMIA r6!,{r0}`/BL/BX r0 and carry-set exit.
Both compare unsigned pointer bounds, advance one slot, call through a
veneer and branch back to the comparison. These are not the recognized
count-derived constructor template. A future general proof must bind
the two linked intervals to their actual pointer comparisons, cursor
advances, indirect target/ISA and exact call continuation, not bless
either array wholesale. An external reference validates semantics,
not Android behavior or physical startup; no production change.
