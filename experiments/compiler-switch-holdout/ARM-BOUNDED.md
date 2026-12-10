# Opt-in bounded ARM switch lowering
Use `--arm-bounded-switch --no-cartridge --java-dir OUT` with the Node
recompiler. It recognizes a reaching unsigned range check, immutable
base (PC literal or ADR), and an exact ARM register-offset load. An
optional normalized immediate SUB before CMP may differ from the base
producer. The two adapters preserve GCC's scalar byte result plus
original scaled ADD PC and Clang's ARM-state absolute LDR PC. Runtime
checks exact base and index; misses run the original read, which can
read ordinary RAM but does not become a generic ROM reader.

Known direct ARM branches into the corridor's interior suppress
lowering. The audit still treats unresolved indirect arrivals
explicitly; declared interior entries are reported separately and
affected instructions still require exact address and row. Lowering
does not prove every apparent target or the completeness of the
whole program. It is not enabled by default: broader CFG/ownership
coverage (including inferred indirect and mixed-ISA arrivals),
nonfixture mode/resource regressions, incompatible timing experiments,
and cost of the additional conservative ROM scan are unverified.

Run `bash experiments/compiler-switch-holdout/check-arm-bounded.sh`
for four relocated synthetic layouts, adversarial static mutations,
and actual JVM RAM miss/out-of-range fallbacks after the ROM is deleted.
Diagnostic entries are explicitly seeded for injection; the independent
real GCC/Clang holdouts can use an empty profile.
