# Independent IWRAM byte-copy admission experiment

Run `bash experiments/iwram-timing-admission/check.sh CANDIDATE [BEFORE]`
with a JDK, Node, GNU timeout, Python and ARM GNU binutils. Set
`JAVA_HOME` and `ARM_NONE_EABI_PREFIX` if required. The candidate needs
the experimental `--iwram-byte-copy-timing` option for the two
supported operation orders, including the post-SUBS GE predicate.
Without it the command is expected to fail. The tested candidate was
`93c6e14`; `0c6cb1c` is its pre-feature compiler baseline.

This fixture is deliberately separate from the timing-oracle suite.
It checks generated Java, admission and state preservation only; it
does not measure mGBA or establish a hardware cycle table.

* An exact ARM byte-copy kernel executes via a table-driven, validated
  IWRAM bank. The positive canonical case proves this test actually
  enables the opt-in. The translated code charges five more model ticks
  than legacy across one successful load/store pair; data is unchanged.
* Noncanonical EWRAM and IWRAM pointers each alias usable guest backing
  RAM. They must still copy the same byte but must not receive the new
  charge. Merely seeing the same mirrored memory is not admission.
* The same machine-code sequence running from ordinary ROM receives no
  timing sites. A different installed bank whose store base aliases the
  iteration counter is also rejected statically, even though its opcodes
  have the same broad pattern. The latter is not executed by the test.
* With the optional pre-feature checkout, Java output from both compiler
  trees is compared byte-for-byte with the option disabled. Independent
  CLI controls reject checkpoint and cartridge-fetch timing composition.

The Java guest starts detached after the synthetic ROM is removed.
The original game runtime, compiler code and private assets are not
part of this change.
