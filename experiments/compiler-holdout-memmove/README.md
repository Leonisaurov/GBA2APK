# Source-only cross-frontend overlapping memmove holdout
Run `bash experiments/compiler-holdout-memmove/check.sh ARM_GCC CLANG ZIG MGBACORE`
with explicit trusted paths, ARM GNU binutils, Python, Node and Java.
No tools or games are downloaded. GCC and Clang build the same original
freestanding C; Zig builds an equivalent original Zig kernel. All six
guest builds target ARM7TDMI, alternate ARM/Thumb, and print kernel code
hashes to distinguish shapes from tool labels. GCC uses GNU assembler
on the actual GCC-emitted assembly. The guest code performs real volatile
word/halfword/byte access (including tails), not builtin memcpy stubs.

Eight independent 64-byte EWRAM rows cover forward/backward overlap,
word plus tail, halfword plus tail, incompatible-alignment bytes, equal
pointer and zero size. The Python oracle uses a source snapshot before
placing bytes; Java computes the exact source index per lane. Each test
checks all 512 bytes including untouched surrounding regions, plus a
separate completion word. Original synthetic guest is removed before
running Java.

Original results: GCC 14.2.1 and Clang 19.1.7 (-Os), Zig 0.14.1
(ReleaseSmall), ARM and Thumb: six distinct instruction bodies. Terminal
memory matches mGBA for all six by F2. At F1 mGBA Zig ARM is in the
forward byte kernel with one destination byte still to write and no
completion mark, while the ordinary JVM finishes all six in F1.
This is a timing observation, not an equality claim or a copy
failure. Reference check uses the known save-state layout of pinned
mGBA 0.10.5 libretro. No real hardware or Android APK was tested.
