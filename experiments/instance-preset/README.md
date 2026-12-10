# Synthetic instance scalar preset

Two relocated synthetic ARM-to-Thumb fixtures put nine signed/raw words at the
tail of a work-RAM instance with paired LDMIA/STMIA and writeback. The payload
values are test data. Structural negatives reject changes of extent, alignment,
register lists, source region and interval overflow. In the optional JVM probe,
a translated consumer evaluates two fields, proving that subsequent RAM writes
are observed instead of rereading the original defaults.

Run `bash experiments/instance-preset/check.sh` and then
`bash experiments/typed-preset/check.sh` with Node and a JDK.
These are research fixtures, not a production lowering or a ROM compatibility
claim. The JVM comparison uses a generated synthetic cartridge.
