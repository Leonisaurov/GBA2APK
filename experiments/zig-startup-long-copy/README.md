# Zig long startup copy: original-flow inspection and detached write oracle
Run `bash experiments/zig-startup-long-copy/check.sh "$PWD"` in a checkout
with Node and a JDK. Four relocated synthetic fixtures (16, 17, 31, and
212 bytes, three source alignments) cover the long branch and reject
40 changed callers, lanes, widths, backedges, return operations or
ranges. The normal compiler produces a synthetic one-block Program;
the stub file is deleted before compilation of the JVM byte-write proof.
Payload and adjacent ROM addresses remain unavailable through generic
runtime reads. This experiment does not modify the normal compiler.

To audit a local author-provided ZamGBA Tilemap Collision ROM:
`node experiments/zig-startup-long-copy/long-copy.js --inspect PATH_TO_ROM 0x12a`.
No author ROM, extracted payload, captures, or compiled files are
needed in source control. The report prints only address arithmetic and
read counts. The original caller subtracts literal EWRAM boundaries,
then uses the literal ROM source in the direct BL. For argument length
212 and word-aligned source, only the long branch is reachable: leading
3,2,1,0 byte stores; 52 aligned word reads starting at offset 4 and
ending at 208, each stored in lane order 0,3,2,1; and the final quartet
at 208,211,210,209. Unlike a loop that copies only the physical
remainder, the real fixed tail repeats the last word even at 212 bytes.
The original guest return is tagged Thumb.

Do not substitute the Java write oracle for the entire guest routine:
it intentionally has no live CPU, saved-stack, CPSR, scheduler, or
cycle effects. A future implementation should keep ordinary execution
and replace only the individually proven data reads, after checking exact
call provenance/live ranges and unchanged linkage. Unverified short
branches and unrelated callers remain outside this proof.
