# Actual Rhino ARM-switch paging microbenchmark

Run with the Factory-pinned local Babel and Rhino files (checksums verified, no download):

```sh
JAVA_HOME=/path/to/jdk bash experiments/arm-switch-rhino-scan/check.sh \
  /path/to/babel.js /path/to/rhino.jar
```

An optional third argument selects a candidate tree with the bounded ARM-switch matcher
and `experiments/compiler-switch-holdout/arm-bounded-proof.js`. It is read only. Requires
Node, Java/Javac, Bash, GNU timeout and sha256sum. Synthetic fixtures and trusted staged
sources are temporary; no APK, Android, commercial ROM, or external action is involved.

Uses Rhino interpreter (-1, ES6), the original staged Factory shim and bounded scanner,
and a small Java bridge reproducing masked-word query semantics and checking page sizes.
It is not the entire Android application's Factory bridge or whole-bundle syntax gate.
Each case uses a fresh JVM. Sparse input and exact-limit dense input each prove one
switch; the latter must see an alternate branch at the last matching word. One match
more must reject the whole search. Aggregate hit totals include the prior load scan.
The ordinary compiler invocation has a test-only sentinel that fails if the experimental
scan is invoked without the flag; it does not enable the flag via Factory.

The timer covers Rhino setup of scripts and execution, not JVM launch or compiler
staging. Linux VmHWM is peak process RSS; the sum of JVM heap pool peaks is not
necessarily simultaneous live heap. Both are diagnostic, not Android predictions.
