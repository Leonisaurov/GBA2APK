# Active-low input and repeat-counter join

Run `node check.js`. Original abstract CFG fixture before Java emission:
KEYINPUT halfword is inverted and narrowed to ten bits, then the same
value is both stored as Held and compared with old Held. On equality
the old count remains untouched; on inequality the delay overwrites
count, even when delay is zero. Both paths reach the same observer join.
The fixture stops before gating/decrement/reload. On this join the
semantic memory value is a phi node, not the source text's first store.

Six positive executions (three cases at two relocated IWRAM addresses).
Twelve negatives cover GPIO/KEYCNT, wrong width of mask, polarity,
inverted branch and comparison disconnected from normalized input.
This does not parse guest/Java code or authorize the replacement of a
32-bit initializer. It is a candidate effect contract, not a claim that
the current compiler computes this CFG proof.
