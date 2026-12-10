# Control-flow holdout, independent of the copy and branch matrix
Call `bash experiments/compiler-holdout-shifts/check.sh MGBACORE LLVM_LIB...`
with trusted explicit paths, an ARM GNU binutils prefix, Node and a JDK.
Sources build entirely locally. The shell prints exact reference/libLLVM
hashes and kernel code hashes. Options O1/O3 are LLVM code-generator
settings, not frontend optimization pipelines. Each synthetic cartridge
is deleted before the Java run.

Nine register-input vectors cover logical and arithmetic shifts, signed
byte extension, signed branches and a default XOR path. F1 compares
nine exact EWRAM words and two canaries separately in mGBA and detached
Java. Thumb may materialize a few constants using PC-relative literals;
there is no indexed/static asset table in the kernel. Duplicate hashes
do not constitute additional distinct codegen patterns.
