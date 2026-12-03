# Already emitted scanKeys: no-repeat/release and counter phase

Uses the exact already emitted JVM classes from the official Celeste
Classic v1.2 detached run (compiler freeze 85a2304, cap 5000,
empty profile, typed-crt/no-cartridge). No gameplay, cartridge bytes,
game rebuild, observed linked initializer or retained game data.
Only Probe.java is compiled. This probe supplies noncanonical delay/rate
and writes its own initial scan state, so it does not verify original
values in the author binary.

```sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
java -Xmx96m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
  -cp "$CLASS_PATH" -d "$tmp" Probe.java
java -Xmx96m -XX:ActiveProcessorCount=1 -cp "$CLASS_PATH:$tmp" com.gba2apk.game.Probe
```

The hook invokes only three already-emitted blocks with verified bounded
return, reads six software fields and compares a separate bit-vector
oracle plus handpicked repeat/count observations. New key resets count
before decrement; unchanged key decrements without reset and reloads on
zero; a full release does not emit repeat, even where the counter later
reloads. With delay zero the change still writes zero, but the decrement
is skipped. Partial release of a previously accumulated chord clears
only the released bit. This measures emitted functional semantics,
not ARM timing, LLVM/Java compilation correctness, or game compatibility.

## Exact tested classes

The frozen source revision is
`85a23044fade2e83975354e0d5278339d97518ab`. For the exact tested binaries
(directory classpath), with no competing copies earlier in CLASS_PATH,
check these fingerprints before running:

```sh
(cd "$CLASS_PATH/com/gba2apk/game" && sha256sum -c <<'SHA'
73f9ca74ac03f9e06508a8205dfc1ba7da0b161c370d3f6a730540dd192bb42d  Game.class
dee61d362853fcc42979c9853f3e5a92145a4c4735718fe466132c363d7f1982  Program.class
275f824dd7f8479471a98677a17299af8e085187d18aff685c7545ecad124740  JavaBlock15.class
SHA
)
```

These are fingerprints of class files, not ROM contents. A compiler
or build change can change the hashes; do not claim that result uses
the exact verified classes without a matching check. No binaries
are included. The unchanged/non-repeat and release cases are
negative controls for reporting a repeat; delay-zero is a negative
control for decrementing after reset. The classpath constructor and
bounded direct block entry do not establish that Celeste boots.
