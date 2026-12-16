# Timer0: salto condicional tomado frente a no tomado

`EXPECT_EXACT=1 bash experiments/timer0-conditional-refill/check.sh MGBA_SRC MGBA_STATIC_BUILD`
genera un cartucho sintético, prueba BEQ y BNE con ambas condiciones en ARM y
Thumb, y elimina el cartucho antes de iniciar el Java traducido. Combina dos
ubicaciones, dos prefijos de trabajo, tres ajustes de espera ROM0 sin
prefetch y dos destinos WRAM: 192 observaciones. Un marcador en R4
distingue el camino tomado del secuencial independientemente del contador.

Añade `ALL_CONDITIONS=1` para ejecutar los 14 selectores condicionales
definidos con las 16 combinaciones iniciales de N, Z, C y V: 10 752
observaciones, cubriendo los saltos tomados y no tomados en ambas ISA.
El modelo de condiciones es independiente del traductor (tabla 5-17 de
[ARM DDI 0029E](https://blogs.igalia.com/aboya/files/2025/08/ARM7TDMI-Manual-1995.pdf#page=142)).
Se captura el marcador antes del bucle terminal, sin esperar un cuadro ni
modificar el estado medido.

El ejecutor stock mGBA fija CPSR, mide el coste secuencial del salto y
observa el llenado de ambas posiciones de la tubería solo si se toma.
Con las opciones experimentales de límites de media palabra, coste de bus y
recarga de ramas de ambas ISA, se compara el delta de Timer0, además del
destino de control, en cada observación. La ruta nueva comprueba la
instrucción directamente, conserva la condición y reutiliza solo una entrada
de despacho existente cuyas instrucciones y continuación coinciden. No
crea un despacho duplicado ni cambia el modo normal.

Control negativo: `DISABLE_REFILL=1 EXPECT_BASELINE_GAP=1` conserva las
pruebas, activa los límites de media palabra pero omite la recarga de
ramas. En el caso reducido difieren los 192 intervalos y colapsan las
96 secuencias que no toman el salto. En el caso completo difieren 10 752
intervalos y colapsan 5 376. Los destinos de control se mantienen.

La medición es local a esos bloques y situaciones sin contención. No
acredita precisión global de Timer0, otras formas de salto u operandos,
prefetch, DMA, IRQ, saltos de retorno, juegos comerciales ni hardware físico.

## Rama hacia atrás, diagnóstico separado

Con `BACKWARD=1`, el salto condicional retrocede a un bloque que deja
el marcador 0x5A y vuelve a la segunda lectura mediante un salto directo.
La ruta no tomada deja 0x37. El destino anterior solo se visita una vez,
sin un bucle que dependa del estado del arnés. El ejecutor mide también el
coste stock del salto condicional por separado del intervalo completo.

En el conjunto reducido (192 casos), los marcadores y el coste stock del
salto coinciden con sus modelos, pero el intervalo Java difiere en los 192
casos; las 96 rutas no tomadas producen dos lecturas idénticas. Quitar solo
la condición de dirección en el emisor no resuelve estos casos. No se cambia
el emisor ni se presenta este perfil como equivalente a los saltos hacia
delante. Se puede exigir paridad futura con `EXPECT_EXACT=1 BACKWARD=1`.

El diagnóstico reducido también compara 96 pares que solo difieren en Z.
Las dos rutas ejecutan un MOV antes de reunirse en la misma lectura; la
ruta tomada añade una recarga del salto condicional y un salto
incondicional completo. La diferencia esperada es el coste secuencial
más dos recargas. El stock coincide en los 96 pares; el Java no coincide
en ninguno. Esta comparación aísla el coste adicional de la ruta tomada
del trabajo previo común y no modifica el traductor.

Con `BACKWARD=1 ALL_CONDITIONS=1` se comprueban los 14 selectores
y las 16 combinaciones NZCV, en dos ubicaciones y ambas ISA, con tres
estados de espera y dos bancos de salida. En las 10 752 observaciones
coinciden los destinos pero no los intervalos de Timer0. Los 5 376
pares de coste adicional coinciden con el modelo en mGBA y no en Java;
los 5 376 caminos no tomados siguen produciendo lecturas idénticas.
No es un problema específico de BEQ/BNE.

## Salto hacia delante con varias instrucciones omitidas

`SKIP_INSTRUCTIONS=3` y `SKIP_INSTRUCTIONS=7` prueban destinos más
lejanos: un MOV que distingue la ruta secuencial seguido de 2 o 6 NOP.
Ejecuta cada variante con `EXPECT_EXACT=1` y los mismos argumentos
de `check.sh`. Pasaron 192 intervalos por distancia en ARM/Thumb. En
la matriz BEQ/BNE, cambiar solo Z permite comprobar una segunda
predicción independiente: tiempo tomado menos tiempo no tomado es
el coste de recarga menos las unidades secuenciales de las 3 o 7
instrucciones omitidas. Eso da 96 pares por distancia, también
verificados en el Java sin cartucho.

No hay cambio del emisor. Esto acota qué distancias hacia delante
ya cubre el modo experimental; no resuelve ramas hacia atrás,
rutas con operaciones de memoria intermedias ni Timer0 global.

### Backward cut admission trace

Use `BACKWARD=1 TRACE_BACKWARD_GATES=1 bash check.sh MGBA_SRC MGBA_STATIC_BUILD`
from this directory. The bounded synthetic fixture traces the existing emitter
in memory; no tracing is enabled in the compiler or in generated programs.
The run asserts identical audit and generated Java bytes with or without tracing.
An emitter change that moves the source anchors fails the trace rather than
silently reporting stale guard decisions.

Both ISAs and both placements have exact backward-branch lowering and an existing
destination owner. The forward-only admission gate leaves them outside
conditional refill, so the scalar instruction filter stops at the conditional
branch before splitting the reads. In all 16 blocks a separate canonical owner
also begins in the fallthrough suffix. A future experimental admission rule
must verify how that suffix is reused, not just enable backward directions or
change cycle constants. This trace does not claim Timer0 timing parity.

### Opt-in backward rejoin subset

`BACKWARD=1 ADMIT_BACKWARD_REFILL=1 ALL_CONDITIONS=1 EXPECT_EXACT=1 bash check.sh MGBA_SRC MGBA_STATIC_BUILD`
exercises the explicitly experimental `--observe-backward-branch-refill`
flag. This flag is off by default. It recognizes a backward conditional with an
exact immediate-marker landing instruction, a plain direct forward jump to
the shared read, and an independently verified canonical fallthrough suffix.
Both taken branches charge their refill using the existing quiet-ROM timing
guards. No ordinary CPU timing mode is changed.

The lifter count excludes a terminating direct jump, so the landing proof
counts and verifies actual instruction annotations and lowered bodies, not
the lifter's accounting count. ARM/Thumb spelling of the same target address
is normalized numerically. A missing shared slice causes fallback to the
existing forward-only path rather than a partial backward timing model.

`BACKWARD=1 ADMIT_BACKWARD_REFILL=1 EXTRA_LANDING_NOP=1 bash check.sh MGBA_SRC MGBA_STATIC_BUILD`
verifies that a different landing shape is rejected: generated Java and
audit bytes match the no-flag translation, and the stock oracle still sees
the extra taken-path fetch. Remaining shapes, real loops, interrupts,
contention and physical hardware are outside this proof.

An independent mixed-fixture control is
`BACKWARD=1 ADMIT_BACKWARD_REFILL=1 PARTIAL_SUFFIX_CONTROL=arm bash check.sh MGBA_SRC MGBA_STATIC_BUILD`
and the same command with `PARTIAL_SUFFIX_CONTROL=thumb`. Fifteen exact
siblings share a compilation with one distinct, deliberately unsupported
canonical suffix. This case retains the exact backward landing and adds a
valid R9 self-move between the second sample and its completion store.
The complete output must match the no-backward-option Java and audit,
preserving fallback across siblings, not just refusing a malformed landing.
Both engines still complete the mutated route and report the same choice.

### Runtime 128 KiB Game Pak fetch boundary

Run `BACKWARD=1 ADMIT_BACKWARD_REFILL=1 FETCH_BOUNDARY_CONTROL=all bash check.sh MGBA_SRC MGBA_STATIC_BUILD`.
The same pinned oracle checks three independent layouts across 16 distinct
128 KiB windows in ROM0. The emitted Java must contain both branch timing
hooks at every site, so these checks exercise the runtime fence rather than
a compiler refusal. With both targets interior, all 192 intervals match.
With the landing aligned to the start of a window, the conditional refill
is fenced. With landing and rejoin in different windows, both refills are
fenced. Both controls retain exact untaken timing and every branch marker
and leave no collapsed reads; the known taken-path timing gaps are checked
against the independent first/sequential fetch formula. Neither control
claims cycle parity for boundary-crossing code.

### Probe-only refill at aligned and cross-window landings

Add `PROBE_BOUNDARY_REFILL=1` to the preceding command to test an
independent opt-in confined to the headless probe. Generated Java is
unchanged; only the probe opts its Game instance in. The two prepaid target
slots use the existing nonsequential/sequential Game Pak costs. At an
aligned landing the ensuing generic fetch still charges the first-halfword
premium, so subtract that premium from the prepaid refill to avoid counting
it twice. The existing wait, DMA, IRQ, ISA, and read-hook restrictions
are unchanged. This fixture does not demonstrate global or hardware
Timer0 parity.

The separate `FETCH_BOUNDARY_CONTROL=straddle` places a conditional branch's
first destination instruction in the last ARM or Thumb slot of the old
128 KiB window, so its second prepaid slot is in the next window. The
unconditional rejoin starts and lands inside that new window. Run this case
with and without `PROBE_BOUNDARY_REFILL=1`. The opt-in now matches all
192 stock intervals: stock prices both prepaid slots as one refill in the
first target's region, then the probe credits the page-entry premium that
generic accounting still adds at the second slot. The default stays
fenced: 96 untaken intervals are exact and 96 taken paths exhibit the
previous gap `refill - 2 * (first - next)`. Stock branch-step accounting
and paired taken overhead are checked separately, and no reads collapse.
This does not enable the probe for normal Android or JVM execution.

### Admission in non-quiet contexts

Add `CHECK_PROBE_FENCES=1` to the straddle command to check the Java
refill hook after the synthetic cartridge has been deleted. Across
interior, aligned, and straddling targets in both ISAs, quiet controls
require the exact prepaid cycles, and enabling IRQ master, arming DMA0
or DMA3, prefetch, an unsupported wait setting, either read observer, or
mismatching the ISA or preceding fetch requires zero prepaid cycles.
These 60 checks test which contexts are admitted, not the timing of IRQ,
DMA or prefetch. The ordinary stock interval comparison still runs.

### Rejoin straddle where the second sample is the first target instruction

Run `BACKWARD=1 ADMIT_BACKWARD_REFILL=1 FETCH_BOUNDARY_CONTROL=rejoin-straddle bash check.sh MGBA_SRC MGBA_STATIC_BUILD` both without and with `PROBE_BOUNDARY_REFILL=1`.
The backward landing and both branch source addresses are in the old window;
only the unconditional rejoin's prepaid slots straddle. The rejoin's first
instruction (the old window's final slot) is the second Timer0 read itself.
The compiler must emit both timing hooks, and stock must charge the rejoin
sequential cost plus both prepaid slots in one step. The paired flags
still differ only in Z, isolating the additional taken path.

In all 192 intervals, 96 untaken paths match exactly and branch markers
match. With the default fence, the 96 taken paths lack the full rejoin
refill. With the probe opt-in, the same intervals instead lack exactly the
entry premium (first minus sequential wait, 1–3 cycles), because the
upcoming slot's generic boundary charge falls after this observation.
Compare with `straddle` above: there, the straddling branch's landing precedes
the second observation and the probe matches. This is diagnostic only; the
runtime and default guard are unchanged.

### Headless-only deferred straddle credit model

Add `DEFER_STRADDLE_CREDIT=1 PROBE_BOUNDARY_REFILL=1` to the bounded
`straddle` and `rejoin-straddle` commands above. The Java compiler
receives a temporary `Game.java` copy with one isolated accounting change:
for a straddling branch, hold the existing first-minus-sequential credit
until generic accounting actually reaches the second prepaid instruction.
The first target must be observed before the second, with the same width
and WAITCNT; another fetch discards the token. The aligned credit is
unchanged. The test compiles the same translated guest and still deletes
the synthetic cartridge before running it.

The original `rejoin-straddle` opt-in remains the negative control: it
deducts the credit at the branch even though the page-entry fetch occurs
after the Timer0 sample. Delaying it should keep `straddle` exact (where
the crossing precedes the sample) and remove that isolated gap in
`rejoin-straddle` (where the crossing follows the sample). The copied
model is not shipping code and does not establish a general token
lifetime across other branches, less restricted execution, IRQ, DMA,
prefetch, or physical hardware.
