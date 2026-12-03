# GNU CRT word-read emission audit test

Run `node experiments/gnu-startup-audit/check.js [BASELINE_CHECKOUT]`
after the audit instrumentation is present. No javac, game execution,
Android, emulator or external ROM. Uses the existing original GNU
CRT fixture at the ordinary budget and then a one-block budget:
the latter must report planned bytes but no represented bytes,
and no generated block may reference the helpers. Audited output
must be byte-identical to ordinary Java output. If given the prior
baseline checkout, the fixture compares that compiler's Java too.

Separate author-ROM measurement (not part of this runner): a bounded
static audit of the public Double Maze 1.2.0 release with the empty
profile found a 1,584-byte linked data initializer and 5,380-byte
IWRAM copy, with zero represented bytes in this particular guarded
word-read lowering. The EWRAM row was empty. The game was not run
and this does not measure other startup models.
