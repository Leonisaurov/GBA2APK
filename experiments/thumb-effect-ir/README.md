# Thumb memory effects, diagnostic only

`bash check.sh SCRATCH_DIRECTORY` here uses a small original assembly,
one assembled ROM and Node. The recompiler is copied to a temporary
overlay: a small classifier receives the raw halfword, site and Thumb
block key before ordinary Java translation. Only accepted (non-alias)
block keys export captured rows. A row without a matching ordinary
lowering is unknown rather than proof; the hook does not consult any
emitted debug comments. GNU symbols are used solely by fixture assertions.

Supported: word and unsigned byte LDR/STR, low-register base and data,
immediate byte offset or low-register offset. Base address comes from its
pre-instruction value; these forms never write back. A load with the
target equal to base nevertheless overwrites that register after reading.
The immediate offset is already scaled in bytes. Effective addresses,
alignment effects, register alias propagation, owner identity, liveness,
and private dispatch are not computed.

PC/SP-relative, high register, halfword and multiple transfers are unknown,
as are other operation families and transformed lowerings. This is neither
an all-instruction graph nor a proof of complete predecessor discovery.
An omitted ARM block, skipped multi-instruction lowering, alias or
missing site must not be interpreted as having no effects. The fixture
compares every generated Java file byte-for-byte with ordinary output.
