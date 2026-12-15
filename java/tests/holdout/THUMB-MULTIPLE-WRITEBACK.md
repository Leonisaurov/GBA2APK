# Thumb STMIA with the base in the list (ARM7TDMI)

The ARM7TDMI-specific expectation is supported by the original ARM
[Data Sheet, ARM DDI 0029E](https://blogs.igalia.com/aboya/files/2025/08/ARM7TDMI-Manual-1995.pdf#page=140),
§5.15.1–2 (printed page 5-34), which gives Thumb STMIA the same writeback
form and cycles as the equivalent ARM STMIA. Section 4.11.6 gives the timing
of the base writeback relative to the stores: storing the base first records
its old value; a base stored second or later records its updated value.
Together these passages support the existing ARM7TDMI model. This is an
inference from ARM's equivalent-instruction and timing description, not a
new run on an actual GBA.

Do not apply a newer architecture's portability rule to this concrete old
core. For comparison, Arm's [AArch32 STM reference, DDI 0597](https://support.arm.com/documentation/ddi0597/2026-06/Base-Instructions/STM--STMIA--STMEA--Store-Multiple--Increment-After--Empty-Ascending--?lang=en)
does not specify the value stored with writeback when the base is listed
but is not the lowest register in the list.

The detached matrix at `tools/tests/detached-thumb-block-order-native.js`
keeps both expectations explicit. Across two placements, two WRAM banks and
four low address lanes, its 128 vectors check 1,536 architectural fields.
The current Java matches the ARM7TDMI model; stock mGBA at
`26b7884bc25a5933960f3cdcd98bac1ae14d42e2` stores the old base in 32
nonfirst-base STMIA fields, matching the other 1,504 fields. This is neither
a test of every core nor a claim about memory misalignment on silicon; the
manual discussion above concerns the value stored, not unaligned bus behavior.
