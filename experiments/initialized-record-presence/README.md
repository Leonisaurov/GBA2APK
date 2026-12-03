# Exact mixed initialized RAM record and detached read presence

With Bash, Node, GNU ARM binutils and a JDK:

```sh
ARM_NONE_EABI_PREFIX=arm-none-eabi- \
./experiments/initialized-record-presence/check.sh
```

`JAVA` and `JAVAC` can override the launchers. The runner creates two
original 280-byte assembly programs with exactly equal flat images and
equal ordinary detached compiler output. Their assembler/linker symbols
and intended source fields differ:

- In the complete record, the zero byte is an explicit field.
- In the second record the same zero byte is an alignment hole, not a
  field. It grants no authority even though the contents match.
- A falsified symbol pointing at a known zero but overlapping another
  field is rejected before any Java source is woven.

The isolated test weave issues word presence only for nonoverlapping
complete typed coverage. It uses a widened unsigned token: the value
`0xffffffff` is present, `0` is present, and `-1L` is absent. At the
specific Thumb load the live link, source/destination and remaining
copy extent must agree. The original load writeback and store are
unchanged. JVM runs start with `new byte[0]`; temporary original images
are removed before each compile and run. The complete record observes
three exact load/store pairs. With the missing field only the first
pair retires; the next read fails before its store or completion marker.

The test gives its own source declarations authority. It does not
authenticate arbitrary source/ELF, infer a member from a symbol's
name or from matching flat bytes, certify later mutable padding, or
add a production recognizer. A production route would need authentic
matching build identity, type/extent/relocation evidence, and exact
scoped reads, including genuine runtime-visible word values. Unknown
padding is not granted by this experiment.
