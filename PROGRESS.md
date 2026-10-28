# PROGRESS.md — Estado vivo de GBA2APK

> Sistema de seguimiento. **Toda tarea completada debe estar aquí con ✅ y su prueba.**
> Fuente de verdad del estado. Ver `AGENTS.md` §6 para el flujo.

**Última actualización:** 2026-10-20

---

## Resumen

| Área | Estado |
|---|---|
| Plan / docs | ✅ Completo |
| Toolchain (JDK/SDK/NDK/Git/QEMU) | ✅ Instalado |
| Build pipeline (apkc) | ✅ Funciona (7 pasos) |
| Recompilador estático (ARM→C) | 🟢 Núcleo ARM completo + testeos |
| Recompilador estático (Thumb→C) | 🟢 Completo + testeos; multi-bloque con dispatcher |
| **Núcleo semántico CPU (`gba_ops.h`)** | ✅ Data-proc completo, probado diferencialmente |
| **Pruebas diferenciales (QEMU)** | ✅ 10000/10000 pass (ARM + **Thumb**) |
| **Prueba de arranque end-to-end (`boot_test.js`)** | ✅ ROM sintáctico: dispatcher+Thumb+SWI+pila OK |
| Runtime hardware (memoria/IO hooks) | 🟢 completo con hooks |
| Dispatcher de bloques | 🟢 BFS multi-bloque ARM/Thumb + tabla + quantum por frame |
| Modos de banco CPU / IRQ / SWI | 🟢 bancos, excepciones, IntrMain emulado, BIOS SWI en C |
| PPU | 🟡 tiles 0-2 + bitmap 3/4/5 + sprites OAM implementados; **ventanas/mosaics/blending y precisión affine: pendiente de verificación en dispositivo** |
| APU / audio | 🟡 Direct Sound FIFO A/B + AudioTrack Java (PSG: TODO) |
| DMA / timers | 🟢 4 canales + 4 timers en el tick de ciclos |
| Save | 🟡 Flash 128K + SRAM implementados con persistencia; **EEPROM: TODO** |
| APK instalable | ✅ Se genera y verifica |
| Prueba en dispositivo | ❌ Sin dispositivo/AVD conectados |

---

## PUNTO DE ENTRADA — cómo retomar esto en una sesión nueva

Leer en este orden: **este bloque** → `docs/SESION_2026-10-20.md` (método, trampas
del entorno y siguiente paso; evita volver a iterar sobre lecturas falsas) →
`docs/SESION_2026-10-20-NOCHE.md` (tanda más reciente: causa raíz del muro
acotada, canales nuevos y siguiente paso concreto) →
`AGENTS.md` §2/§4/§5 → `docs/BIOS_CONVENCIONES.md`
(numerales §1 tabla SWI, §2 retorno de BIOS, §3 SoftReset/RegisterRamReset,
§4 autocaída IWRAM,
§5 tabla de trazas + §5.1 canales del harness, §6 costes).

### Estado verificado (2026-10-20, segunda tanda del día — tras corregir la numeración SWI)

| Prueba | Resultado |
|---|---|
| `node tools/tests/boot_test.js` | **OK** (5,5 s eco) — sin regresión tras la reescritura del BIOS |
| `SMOKE_BLOCKS=40000 GBA2APK_TRACE=1 node tools/tests/rom_smoke.js` | **278 353 bloques ejecutados** (antes: 3, en bucle) — `RESULT PC=08000738 T=1 BLK=0x43f51 UNDEF=1` |
| `SMOKE_BLOCKS=100000` (v3, cierre de sesión 2026-10-20, modo térmico -O0) | **UNDEF=0**; arranque llega hasta `0x08000320`↔`0x03003580` (dispatcher de tareas ↔ IntrMain) y **se queda en bucle**: DISPCNT=0x0080, fb 1 color, CPSR de cierre de frame `0x200000d2` (modo IRQ). Con los fixes (46)(47)(48) aplicados |
| framebuffer | sigue uniforme (RegisterRamReset pone DISPCNT=0080h: blanco forzado — ver `docs/BIOS_CONVENCIONES.md` §3.3) |
| APK | **NO reconstruido** con los fixes de esta sesión. Nivel 1 verificado **solo a nivel de objeto**: `clang --target=aarch64-linux-android24 -O2 -mstrict-align -c android/cpp/gba_runtime.c` compila limpio sin trazas. El `build.bat` completo queda pendiente (100k unidades; la caché está en la variante -O0+TRACE, así que pagaría recompilación casi total → calor) |

### El muro del arranque, explicado (tanda de noche del 2026-10-20)

La pregunta que quedó abierta («¿quién escribe `0x06110000` en `0x03003550`?»)**
**estaba mal planteada**. Hechos medidos con canales validados (ver
`docs/SESION_2026-10-20-NOCHE.md` §2 para la evidencia de cada uno):

- El blob de `0x08000248` (INTRT, clonado a IWRAM `0x03003580`) es el IntrMain del
  juego: 15 entradas indexadas por bit de tipo, callback `[[base+0x10]+r12]`,
  despacho `BX R0` en `0x08000370` tras pasar a **SYS+I+D**.
- `base = [0x03007438]` (doble indirección desde el pool `0x0800039c`). La palabra
  `0x03007438` **no aparece en ningún literal del ROM** (0 hits, búsqueda sin
  alinear): la rellena `InterruptInit()` del juego más tarde. En nuestra corrida
  vale **1**, y el 1 se lo puso el propio blob (`strh #1,[base+8]` con base 0/1).
  De ahí el callback salvaje `0x06110000` — **no lo construye ninguna instrucción**.
- `wr`/`w1` filtraban `a < 0x04000000`, así que **las escrituras a EWRAM eran
  invisibles**: de ahí la sensación de que «nadie» escribía ese valor.
- La clave indefinida real es **`0x030035FF` con T=1 en modo SYS** (`hw` siempre lo
  dijo: `BLK=03003580 UNDEF=000003ff`, `CPSR&0x1F=0x1F`). Es el **clon IWRAM
  ejecutándose en Thumb** dentro de un bloque ARM por construcción: se come su
  propio pool (`0x03003640-0x0300367c` lleno de registros en lugar del pool en
  `0x03003654`) y acaba saltando a VRAM. **Esa es la causa raíz, no el valor.**
- El hilo principal **sí progresa** (68 claves únicas en `bt`: entry →
  RegisterRamReset → IME=0x7FFF → loader → lazos de threads `0x081dc8xx`/
  `0x081dd6xx`/`0x081e410x`). No es un bucle de re-arranque.

Intento de fix aún **no activo**: `gba_intr_dispatch_guard(key)` (runtime + dispatcher
en `master.c`) rechaza despachar callbacks fuera de rango con código y devuelve por
`SPSR_irq` → centinela `0x139`. Tres versiones, ninguna disparó (exigía pc del BX,
luego modo IRQ, luego `!T` — y el modo correcto es SYS **con T=1, que es el bug**).
Muleta: decidir si se queda como red o se retira tras arreglar el Thumb del clon.

Instrumentación nueva (no invalida unidades): canales `bz` (base del IntrMain con
R12+CPSR), `w2` (permanente: quién escribe `0x03007438`/candidatos de base), `rd`
ampliado a EWRAM `0x02000000-0x02000300`, `sz` (auto-validación del canal), y
`mw` arreglado — el bucle estaba **fijado en 5 rangos** y tiraba los nuevos en
silencio. Herramienta: `tools/mkelf.js` (blob plano → ELF32-ARM
para `llvm-objdump`; ya promovido).

Siguiente paso: **por qué el clon `0x03003580` corre con T=1** (candidatos: `bl`
mal remapeado del clon, siembra de `bx r0` del bloque `0x08000320`, retorno del
thunk BIOS) y **comprobar que el clon no escribe dentro de sí mismo** comparando
`mw 0x03003640..` contra `mw 0x08000740..`. Detalle en la sesión §4.

### El bloqueador documentado el 2026-10-20 por la mañana era un **síntoma, no la causa**

La causa real era la **numeración de los SWIs corrida +1** (la «corrección» de la
sesión anterior se apoyó en una cita de GBATEK recordada, no leída): el `SWI #1`
de arranque de FireRed es **RegisterRamReset(0xFF)** — que **devuelve** — y se
ejecutaba como SoftReset → bucle de re-arranque eterno con UNDEF=0. La leyenda
del «RSB/cargador secundario en 0x03007F00» era su diagnóstico fantasma:
**no existe tal mecanismo** (ver BIOS_CONVENCIONES §3.2 — 8 fuentes independientes,
incluido el fuente `libagbsyscall.s` de pret/pokefirered y la prueba física de
la pareja `SWI 1; SWI 0` en `0x081e3bf4` de este mismo ROM).

Corregido hoy: numeración real (00 SoftReset, 01 RegisterRamReset, 02 Halt,
03 Stop, 04 IntrWait, 05 VBlankIntrWait, 13 Huffman…), implementación completa de
RegisterRamReset/SoftReset/IntrWait sobre hechos verbatim, bug del `R[14]`
pisado por `gba_swi_enter` (el envoltorio `SWI; BX LR` volvía a sí mismo), IF
**en 0x04000202 con W1C** (estaba en 0x206 — zona *Not used* — y el ack de IRQ
de los juegos se perdía) y **timers en 0x04000100** (estaban en 0x04000000+i*4:
encima de DISPCNT/BGCNT — los timers nunca habían funcionado y el hook de
lectura envenenaba DISPCNT).

### El bloqueador actual (historia de la cascada; la causa raíz está en el §de arriba)

Cascada de fixes del 2026-10-20 (tarde/noche), cada uno descubierto EJECUTANDO FireRed:

- (41) **Bloques cortados sin terminador no avanzaban R[15]** → el dispatcher
  repetía la misma clave infinitamente. `buildBlockTop` ahora emite la caída
  `R[15]=a` con sucesor y descarta bloques que empiezan en dato.
- (42) **Lectura BYTE de TMxCNT_L no devolvía el contador vivo**; KEYINPUT=0x03FF
  y RCNT=0x8000 en `gba_runtime_init` (active-low: con gba_mem a 0 el ROM veía
  todos los botones pulsados).
- (43) **THUMB.6 LDR de pool: la dirección literal es `(PC & ~2) + imm*4`**.
- (44/45) **Thunk IRQ del BIOS verbatim (GBATEK rom 0x128)**: marco `stmfd`,
  R14=0x00000138, llamada SIEMPRE en ARM, retorno `ldmfd + subs pc,r14,#4`
  interceptado por el dispatcher como clave centinela.
- (46) **CpuSet con el bit 26 invertido** y CpuFastSet contando los bits de
  control como bloques (ver arriba en la lista de bugs).
- (47) **Hooks de lectura sin guarda de región**: el «salto a 0x06110000» que se
  perseguía desde la tarde **era un artefacto del instrumento**, no del juego.
- (48) **`R14_svc` perdía el bit de modo** → los envoltorios `SWI; BX LR`
  devolvían en ARM a mitad de instrucción y el lifter fabricaba bloques fantasma
  (p. ej. `0x080003b0`/`0x080006a8` liftados como ARM cuando el byte es Thumb).

Estado medido tras (41-48) (modo térmico `-O0`, 100k bloques, 6-8 frames):
**UNDEF=0**; el arranque recorre entry → RegisterRamReset → loader secundario →
`0x081dc1xx` (copias) → `0x081dd675` (lazo KEYINPUT/VCOUNT) → IntrMain cada
vblank con marco BIOS correcto; la tabla de handlers **se copia bien** desde
`0x081e9f98` al hueco de 32 bytes en `0x03003540` (autores trazados con `w1`:
bloque `0x080006a9` en bucle de 13 palabras). **No avanza más allá**: DISPCNT
sigue en `0x0080` (blanco forzado), el framebuffer tiene 1 color y el hilo
principal queda en modo IRQ al cerrar cada frame (`CPSR=0x200000d2`).

El hecho abierto, con evidencia limpia (canal `w1`, que ahora es circular):
**(SUPERSEDADO por la tanda de noche: el `0x06110000` no lo escribe nadie al
registro — es `[base+0x10]` con base 0/1; ver «El muro del arranque, explicado») el
blob autocontenido en `0x03003500`-`0x030035FF` (el ROM lo carga desde
`0x08000248`, INTRT=0x08000248 al arranque y luego 0x03003580) contiene registros
de callback de 4 palabras `{tipo, callback, contexto, siguiente}`, y en NUESTRA
memoria el campo *callback* vale `0x06110000`/`0x06110001`/`0x06110004` en todos
los volcados (`0x03003550`, `0x03003518`, `0x03007F00`, `0x02011000`-alias). El
bucle de copia del loader (`0x080006a9`, 13 palabras desde `0x081e9f98`) escribe
**lo correcto** (`0x03003550 ← 0x08000739`), pero más tarde el propio IntrMain
(clave 0x18 → 0x03003580, canal `w1`) lo **sobrescribe** con `0x06110000`. Por
eso el handler pedido cada vblank es un salto a VRAM: el vector queda en R15
(`mw`: el par de medios `0x1106,0x0000`) y la entrada diferida de IRQ lo tapa —
UNDEF=0 no significa que el hilo principal esté sano.

Nota contable: el par de medios `0x0006,0x1100` es exactamente `0x06110000`; y
`0x06110004 = 0x06110000 + 4`. Es decir, un único «handler» registrado mal una
vez se propaga como +4 por la ruta de retorno. Primer experimento para la
siguiente sesión: volcar con `mw` la ventana `0x03003500-0x03003600` ANTES y
DESPUÉS de la primera entrada a IntrMain (frame 1 vs frame 2) para acotar el
bloque que corrompe el campo callback, y leer sus 4 instrucciones previas.

### Comandos

```bat
:: El ROM está en la RAÍZ del repo (no en roms/): "Pokemon - FireRed Version (USA,
:: Europe) (Rev 1).gba" — sin argumento, rom_smoke.js usa esa ruta por defecto.
:: (Una ruta equivocada sí falla ruidoso con ENOENT, pero deja el rom.bin viejo.)

:: MODO TÉRMICO (el que se usa al iterar desde 2026-10-20 tarde): -O0, 1 job,
:: prioridad idle — clang ~4-6x mas rápido y medio núcleo; la semántica validada
:: es idéntica (los bugs que cazamos son de levantado/semántica, no de codegen).
:: Dejar -O2 SOLO para la pasada final de confirmación (espacio de caché aparte
:: por flags, no se pisan entre sí).
set GBA2APK_ECO=1&& set GBA2APK_JOBS=1&& set GBA2APK_ECO_PRIORITY=idle&& set GBA2APK_TEST_O=O0&& set GBA2APK_TRACE=1&& set SMOKE_BLOCKS=100000&& node tools/tests/rom_smoke.js

:: pasada de cobertura completa — v2 quedó invalidada por el fix del bug (39)
set GBA2APK_ECO=1&& set GBA2APK_TRACE=1&& set SMOKE_BLOCKS=100000&& node tools/tests/rom_smoke.js

:: iteración barata (~10 s cuando las unidades están cacheadas) — ojo: a 40 000
:: la cola BFS se trunca y deja huecos que se leen como fallos (los dos UNDEFs
:: medidos hoy, 0x08000738 y 0x08000374, lo eran en parte)
set GBA2APK_TRACE=1&& set SMOKE_BLOCKS=40000&& node tools/tests/rom_smoke.js

:: interpretar las trazas (agrega DMA / CpuSet / escrituras IWRAM / claves indefinidas)
node tools/tests/iw_parse.js tools/tests/smoke_out/qemu_live.log

:: los canales del harness (tr/rd/wr/w1/mw/cps) se leen directo, p.ej.:
grep -a 'w1 PC=' tools/tests/smoke_out/qemu_live.log | grep -av 'PC=00000000 T=00000000 BLK=00000000' | sort -u
:: (frames como argumento posicional de rom_smoke.js: `… rom_smoke.js "<rom>" 6`)

:: regresión rápida del dispatcher
node tools/tests/boot_test.js
```

**Nunca** medir con un ROM de más bloques que `SMOKE_BLOCKS`: la cola BFS se trunca
con el tope y deja huecos que se leen como fallos de semántica.

### Deudas que una sesión nueva debe conocer

1. **Pasada 100k v2 en curso** (tras el fix del bug (39); la v1 terminó hoy y su
   UNDEF quedó explicado). Si muere el portátil otra vez: reanudar es tan fácil
   como volver a correr el comando (sello + caché por fichero). Los UNDEFs por
   truncado de cola se LEEN como fallos de semántica — no diagnosticar ninguno
   con el tope bajo.
2. **Nivel 1 pendiente**: `android/build.bat` no se ha corrido desde la reescritura
   del BIOS de hoy — obligatorio antes de dar nada por cerrado.
3. **`ccache.js` no hashea cabeceras**: solo el `.c` fuente entra en la clave del
   objeto. Cambiar `gba_runtime.h` NO invalida los `.o` cacheados → binario mixto.
   Hoy es inocuo (solo se tocó un comentario del .h), pero hay que saberlo: si se
   cambia una cabecera con efecto real, limpiar `tools/tests/cache` o tocar el
   fuente que la include.
4. **Dead code menor**: `gba_recomp_restart_entry` (template master.c) ya no la
   llama el runtime (SoftReset usa `gba_reset_requested` directamente) — limpiar o
   documentar cuando se toque el template por otro motivo.
5. **QEMU huérfano**: matar el script no mata la VM. `tasklist | grep -i qemu` →
   `taskkill /F /PID`. (Verificado tras parar la pasada de hoy: sin huérfanos.)
6. **Permisos**: el usuario **prohibió adb** hasta tener un producto verificado offline.
   No instalar en dispositivo sin permiso explícito. Y filtrar salidas para no exponer datos.
7. **Instrumentación activa**: tags `0x4E/0x4F/0x51/0x52/0x53/0x55/0x56/0x54/0x5A`
   bajo `GBA_TRACE` (inofensivos en Android). Decidir cuáles se quedan al cerrar el arranque.
8. **El synth ROM de `boot_test` no es evidencia de hardware** — sus claves impar son
   andamiaje. Para hechos de BIOS/IWRAM: GBATEK verbatim + `libagbsyscall.s` de
   pret + trazas del ROM real.
9. Pendientes clásicos: EEPROM save, PSG, ventanas/mosaic/blending/hblank IRQ,
   precisión affine, Huffman/RL/Diff + MultiBoot + CustomHalt SWIs (hoy: TODOs honestos).

---

## Checklist por fase

### Fase 0 — Entorno
- [x] Git 2.55 en PATH
- [x] JDK 17 (`C:\Users\leoni\tools\jdk-17`)
- [x] Android SDK (build-tools 34, platform 34, cmdline-tools)
- [x] NDK r26.1
- [x] Variables `JAVA_HOME`, `ANDROID_HOME`, `NDK_HOME` persistidas

### Fase 1 — Análisis ROM
- [x] `tools/rom_header.js` lee header, validación checksum (GBATEK)
- [x] `docs/ROM_ANALYSIS.md` — BPRE, Rev1, Flash 1M
- [x] SHA256 registrado

### Fase 2 — Recompilador estático (`tools/recompiler.js`, `tools/arm.js`)
- [x] Lee ROM byte a byte
- [x] Calcula entry point real (desde `B` del header)
- [x] Desensamblador ARM (data proc, multiply, BX, LDR/STR, LDM/STM, B/BL, SWI)
- [x] **Transpila ARM → C real** — MOV, ADD/SUB, AND/ORR/EOR, LDR/STR → runtime
- [x] **`recompiler.js` refactorizado** para importar `tools/arm.js`
- [x] **Traducción usa el núcleo semántico** `gba_dp`/`gba_cond` centralizado
- [x] **Núcleo semántico `android/cpp/gba_ops.h`** — probado diferencialmente
- [x] **Desensamblador Thumb completo** (`disasmThumb`, layouts GBATEK THUMB.1–.19,
      cruzados contra llvm/objdump + qemu t16.decode)
- [x] **Transpila Thumb → C** (`translateThumb`: ALU/shift/multiply/memoria/pila/
      ramas/BX/BL-32bits/SWI; ops de datos sintetizan ARM DP → `gba_dp`)
- [x] **Dispatcher de bloques**: BFS de bloques alcanzables (entry + ramas estáticas +
      semillas de punteros de código del ROM + puntos de retorno de BL); tabla ordenada
      `(addr|estado T) → fn`; ejecución por quantum con presupuesto de ciclos/frame
- [x] **Modos de banco del CPU** (USR/SYS/FIQ/IRQ/SVC/ABT/UND + SPSR + MRS/MSR reales);
      retorno de excepción `MOVS PC,Lr` → `gba_dp_exc`; entrada IRQ por IntrMain emulado
      (callback INTRT 0x03007FFC)

### Fase 3 — Runtime de hardware (`android/cpp/gba_runtime.*`)
- [x] Memoria mapeada GBA + **hooks de escritura/lectura IO** (timers vivos, DMA, FIFO, save)
- [x] Redirección ROM, `gba_io_read/write`
- [x] PPU: modos bitmap (3,4) + **modo 5**
- [x] PPU: modos tile (0,1,2) con BG regular (scroll, flip, 4bpp) + **affine** (pend. verif. precisión)
- [x] PPU: sprites OAM (128 obj, tamaños, rotación 8.8, 16bpp, paletas, prioridad;
      direccionamiento 1D/2D marcado para verificación en dispositivo)
- [x] PPU: VBlank timing + flag DISPSTAT + IRQ por IF/IE/IME
- [ ] PPU: ventanas (REG_WIN), mosaics, blending alpha, hblank IRQ — TODO
- [x] APU: Direct Sound FIFO A/B consumidos por timer0/1 con anular + drenado JNI
- [ ] APU: PSG (channel 1-4) — TODO documentado (FireRed usa casi todo Direct Sound)
- [x] DMA (4 canales): inmediato/vblank/timer, 16/32b, incrementos, repeat, IRQ
- [x] Timers (4): prescalers, overflow, encadenamiento, IRQ, rate de audio
- [x] Save: SRAM (0x0E000000) + **Flash 128K** (protocolo de comandos, ID, programación)
      con persistencia a archivo de la app; **EEPROM 8/16K: TODO** (SPI por patrones de lectura)
- [x] BIOS SWIs en C con **numeración verbatim (2026-10-20)**: 00 SoftReset (flag
      0x03007FFA), 01 RegisterRamReset (bits 0-7 + DISPCNT=0080h), 02 Halt, 03 Stop,
      04 IntrWait / 05 VBlankIntrWait (flag BIOS [0x03007FF8], IME forzado), 06 Div,
      07 DivArm, 08 Sqrt, 09/0A ArcTan(2), 0B CpuSet, 0C CpuFastSet, 0D checksum
      (BAAE187F), 0E/0F affine, 10 BitUnpack, 11/12 LZ77
- [ ] BIOS SWIs restantes — TODO: 13 HuffmanUnComp, 14-18 RL/Diff, 25 MultiBoot,
      26 HardReset, 27 CustomHalt («OddFix» de la doc anterior no existe en GBA)

### Fase 4 — Integración APK
- [x] JNI (`gba2apk.c`) — init(+ruta save), frame, input, framebuffer, drain audio, rate
- [x] MainActivity: carga ROM, SurfaceView, **mapeo completo de botones**
      (D-pad, A/B, L/R, Start/Select, multitouch), **AudioTrack** en hilo aparte
- [x] ROM embebida (`assets/rom.gba`)
- [x] Build genera `app-final.apk` válido (aapt2 + llvm-readelf)
- [x] Guardado de save a almacenamiento Android (`files/firmware.sav`, volcado en frame)

### Fase 5 — Pruebas
- [x] Nivel 1: compilación OK (`build/app-final.apk`, exit 0)
- [x] Nivel 2: `.so` AArch64; símbolos `gba_exec_quantum`/`gba_recomp_start` presentes
- [x] Nivel 3 (semántica): pruebas diferenciales ARM7TDMI — 10000/10000 pass
- [x] Nivel 3 (memoria): LDR/STR/SWP, LDM/STM, offset por registro, media palabra — pass
- [x] Nivel 3: ramas B/BL/BX y CLZ — pass
- [x] Nivel 3: **Thumb completo** (17 familias) — **10000/10000 pass**
- [x] Nivel 3: **cruce de decodificación Thumb**: 54382 codificaciones vs tabla llvm
      completa; divergencias solo en 0xB6xx (SETEND/CPS/BKPT = ARMv6+, no existen en
      ARM7TDMI) — correctamente indefinidas en nuestro decodificador
- [x] **Nivel 3: boot test end-to-end** (`tools/tests/boot_test.js`): ROM sintáctico
      (ARM→BX→Thumb loop, bl, bx lr, SWI Div, self-loop) ejecutado bajo qemu-aarch64
      con el dispatcher real → R0=0x0E, R4=3, 0 bloques indefinidos, estable 6 frames
- [ ] Nivel 4: prueba en dispositivo real — **pendiente** (sin dispositivo/AVD;
      `adb devices` vacío)

---

## Infraestructura de pruebas

- `tools/arm_ref.js` — golden model independiente ARM + **Thumb** (`evalThumb`).
- `tools/tests/gen_vectors.js [N]` — 36 buckets: 18 ARM + **18 Thumb** (todas las familias).
- `tools/tests/run_semantic.js [N]` — compila y ejecuta el C traducido bajo QEMU aarch64.
- `tools/tests/thumb_xcheck.js` — cruza `disasmThumb` con la tabla llvm de las 65536
  codificaciones (artefactos en `tools/tests/thumb_probe/`).
- `tools/tests/boot_test.js` — prueba de integración del pipeline completo (synth ROM →
  recompiler → dispatcher + runtime reales bajo QEMU).
- `tools/tests/ccache.js` — compilación paralela de las unidades con **caché de
  objetos compartida** por las pruebas offline. `obj/<flagsid>/<nombre>.<hash>.o`:
  cada juego de flags tiene su espacio y cada versión del fuente el suyo, así que
  boot_test (synth ROM) y rom_smoke (ROM real) no se invalidan entre sí. Sustituye
  a los `Start-Job` de PowerShell (un runspace de powershell.exe por fichero).
- `tools/eco.js` + `tools/tests/semi_probe.c` — modo eco y sonda del ABI de
  semihosting (números de op, modos de SYS_OPEN, semántica de SYS_EXIT).
- Requiere QEMU (`C:\Program Files\QEMU\`). Uso: `node tools/tests/run_semantic.js 10000`,
  `node tools/tests/boot_test.js`, `node tools/tests/thumb_xcheck.js`.

### Modo eco (pruebas sin freír el portátil)

Las pruebas QEMU son lo más caro del repo: 215 MB de C generado + una VM TCG que
traduce código ARM64 en x86. Con `GBA2APK_ECO=1` se estrangula el host **sin tocar
la semántica** (los ciclos GBA los aporta el dispatcher, no el reloj del host):

```bat
set GBA2APK_ECO=1 && node tools/tests\boot_test.js
```

| Variable | Efecto |
|---|---|
| `GBA2APK_ECO=1` | prioridad `BelowNormal` + afinidad (2 núcleos) en el proceso de prueba; **los hijos heredan** (powershell → clang → qemu). Añade `-accel tcg,thread=single` a QEMU y baja los jobs de clang a 2. |
| `GBA2APK_ECO_CORES` | núcleos visibles (default 2; 0 = sin límite) |
| `GBA2APK_ECO_PRIORITY` | `belownormal` (default) \| `idle` |
| `GBA2APK_ECO_SHIFT` | `-icount shift=N,sleep=on`: cuanto mayor, menos CPU y más muro |
| `GBA2APK_JOBS` | jobs de clang (válida también sin eco) |
| `GBA2APK_TRACE=1` | reactiva las trazas del dispatcher (`-DGBA_TRACE`): sin ellas un QEMU colgado es opaco |
| `GBA2APK_TEST_O` | nivel `-O` de las unidades (default `O0`, ver bug abierto #1) |

`compile_units.ps1` (build del APK) entiende `GBA2APK_ECO`/`GBA2APK_JOBS` por sí
sola, sin node.

### Costes medidos (línea base, 2026-10-20)

Pasada completa de `rom_smoke` con cobertura total (100000 bloques, 52 fuentes,
~215 MB de C) a `-O2`, en **modo eco** (2 jobs, BelowNormal, 2 núcleos):

| Fase | Tiempo | Nota |
|---|---|---|
| compilar(unidades) | **28 m 5 s** | 50 unidades `-O2`. El coste dominante, con diferencia |
| recompilar | 22,2 s | `recompiler.js` sobre el ROM real |
| qemu | **3,2 s** | 5 frames del dispatcher bajo TCG |
| enlazar | 2,3 s | 52 objetos → ELF |
| hash fuentes | 0,55 s | md5 de 215 MB |
| fb→png | 0,04 s | |

Consecuencias, y corrigen una intuición que iba mal:

* **TCG no es el cuello de botella** (3 s). Ajustes tipo `-accel tcg,tb-size` no
  valen nada aquí; no los hacer.
* Todo el coste está en **compilar 215 MB de C**. Por eso lo importante es la
  caché de `ccache.js` — medida la segunda pasada: **29,3 s** en total con las 52
  fuentes cacheadas (`boot_test`, 7,1 s) — y el `writeIfChanged` de `recompiler.js`.
* Eco (2 jobs) ≈ 28 min frescos; sin eco (6 jobs) será ~3-4× más rápido pero
  caliente. Es una pasada **única por ROM o por cambio de flags**, no por iteración.
* `compile_units.ps1` (pool de clang): 2 ficheros en 3,8 s.

**Segunda medición, tras quitar el coste de re-generar el C** (sello
`tools/generated/units_stamp.json` en `recompiler.js`): en la pasada caliente el
`recompilar` era 20,8 s de los 29,0 s totales. Ahora:

| Fase | 1ª pasada | 2ª pasada (con sello) |
|---|---|---|
| recompilar | 20,8 s | **1,3 s** |
| compilar(unidades) | 2,7 s | 2,4 s (52/52 cacheadas) |
| enlazar + qemu + png | ~5,5 s | ~5,4 s |
| **TOTAL rom_smoke** | 29,0 s | **9,1 s** |

Mismo `RESULT` en ambas (`PC=03003580 BLK=0x6cba UNDEF=1`), así que el sello no
cambia el resultado de la prueba. Iteración warm: **3,2× más rápida y en modo eco**.

#### Tercera medición: el coste oculto era el ACOPLAMIENTO de caché

La cifra de «9,1 s warm» solo vale si **no se toca `gba_runtime.c`**. Medido al
añadir una traza de depuración al runtime:

```
[cc] 52 fuentes [8638d5a1]: 0 cacheadas, 52 a compilar   →  compilar 23 m 33 s
```

Un cambio en un fichero de 40 KB recompilaba los 215 MB de unidades, porque
unidades y runtime se compilaban **con las mismas flags en el mismo espacio de
caché**. Throughput real de clang sobre el C generado, a `-O2`, mono-hilo:
**≈0,72 MB/s** (→ 215 MB ≈ 5 min por núcleo; 2 jobs en eco ≈ 28 min; 6 jobs ≈ 9 min).

Corrección en `rom_smoke.js`: unidades y fuentes baratas (`gba_runtime.c`,
`smoke.c`) se compilán en **dos espacios de flags distintos** aunque las flags
sean idénticas (el id de caché es el MD5 de las flags; `-DGBA_TEST_RUNTIME` es
el marcador que los separa y no cambia el código generado). Coste de iterar
sobre una hipótesis de depuración: **23 min → ~5 s**.

Regla práctica: **cualquier cosa que se toque al depurar debe vivir fuera del
template de `recompiler.js`**, porque cambiar `master.c` (declara los 100 000
`extern gbb_N`) vuelve a invalidar el cuerpo entero.

**Cuarta medición, ya separados los espacios** (tocar solo `gba_runtime.c`,
unidades 52/52 cacheadas, 15 frames + `fb.png`):

```
compilar(unidades)  1.9 s · compilar(runtime) 3.1 s · enlazar+qemu ~5 s
TOTAL rom_smoke    11.1 s
```

### Relocaciones ROM → IWRAM (el motivo real del framebuffer negro)

`rom_smoke` paraba con `UNDEF=1` en `PC=0x03003580`. Las trazas del runtime
(`0x2A` escrituras IWRAM, `0x2C/0x2D` DMA, `0x0B` CpuSet — parseables con
`node tools/tests/iw_parse.js`) dicen qué ocurre:

| Escritor | Escribe | Fuente |
|---|---|---|
| bucle de arranque `0x080006a8` (STR R2,[R0],{r4-r6}) | `0x03003544..0x03003574` | par `(0x081e9f98, 0x03003540)` de la tabla en `0x080006ec` |
| `0x081e3bd4` vía **SWI 0x0B CpuSet** | `0x030028e0..0x03002b1a` | `0x081dc114` |
| `0x08000996` | `0x03000000..0x030000c2` | pila/datos, no código |

Es decir: **FireRed se copia IntrMain y otras rutinas a IWRAM y las ejecuta
desde allí**. El BFS solo levanta la imagen del ROM, así que esas direcciones no
tenían bloque.

Intentos fallidos de descubrirlo estáticamente (documentados para no repetirlos):
buscar el literal `0x03003580` (1 solo hit), validar entradas de 12 bytes
`{src,dst,ctrl}` (115 falsos positivos — el `ctrl` coincidía con codificaciones
Thumb), y exigir rachas ≥3 (0 tablas). **No hay formato reconstruible**: el
`{0x081e9f98, 0x03003540}` de la tabla es *data* leída por el bucle de copia, y
el tamaño no está en ningún campo legible.

Mecanismo adoptado: `tools/iwram_relocs.json` declara `{rom, iwram, len, thumb}`
y `recompiler.js` **clona** el bloque ya levantado con la clave de IWRAM
(delta constante). Es válido porque esas rutinas son PIC (ramas relativas →
encadenan entre clones); los literales se leen por PC absoluto, o sea el pool del
ROM, que sigue accesible. Presupuesto de clones propio (20 % de `maxBlocks`),
porque el BFS consume el tope entero y sin presupuesto aparte no clonaba nada.

### Bugs de instrumentación cazados mientras se diagnosticaba lo anterior
(26) la cota de 64 trazas de IWRAM se saturaba con la **pila** (`0x03007Fxx`), que
es lo primero que se escribe: filtrar a la zona de código `< 0x03007D00`.
(27) `0x2A000000 | a` y `d << 1` **desplazaban el prefijo del tag**: una traza DMA
se leía como 512 escrituras IWRAM. Los tags deben enmascarar el dato a bits 0-23.
(28) el sello `units_stamp.json` solo miraba ROM+tope: editar la **lógica** del
generador no lo invalidaba y el smoke releía unidades viejas creyendo estar al
día. Ahora entran también `recompiler.js` y `arm.js` en la clave.
(29) **`STUCK` falso positivo**: el umbral de 150000 bloques por frame es menor que
un frame real (~234000 bloques a ~1,2 ciclos/bloque), así que marcaba así cualquier
frame sano. Eliminado: el único cuelgue posible es *dentro* de un bloque y lo corta
el timeout de QEMU. (30) `boot_test` y `rom_smoke` escribían en el **mismo
`tools/generated/units`**, así que alternar pruebas borraba la caché de la otra
(medido: 7 m 47 s en vez de 30 s). Separados con `--out units_synth`.
(31) si `smoke.c` no compila, el proceso sale antes de borrar `qemu_live.log` y
quedaba el log de la corrida anterior leyéndose como actual (dos diagnósticos
míos se apoyaron en log rancio). Ahora el log se borra **antes** de compilar.
(32) **agujeros de lifting por `visited` optimista**: la clave se marcaba al entrar
en `buildBlockTop`, pero hay salidas que abandonan el bloque sin emitirla; las
direcciones atravesadas quedaban marcadas y sus caídos (p.ej. el `BX LR` al que el
BIOS devuelve un SWI) nunca llegaban a ser inicio de bloque. `visited` es ahora
local y solo se publica si el bloque existe; lo descartado va a `discarded`.
(49) **El volcador de memoria huésped byte-a-byte produce nibbles sueltos**: sin
`dm[p]=0` por línea, `SYS_WRITE0` concatenaba y el `hex.slice(i,j)` de Node cortaba
por el medio → se leían palabras «corruptas» (`0x43002000`) que **no existían** y se
persiguió un fantasma varias horas. El canal fiable es `emit()` con `ph()` (hex8
alineado, una palabra por campo); el volcador actual (`mw`) usa ese canal.
(50) **`R[15]` no identifica nada dentro de un bloque**: el código recompilado solo
escribe R15 al saltar, así que la traza «PC que escribe» daba siempre la dirección
de ENTRADA (aparentemente Thumb, aunque el bloque fuera el fantasma ARM). Los anillos
de escritura ahora guardan `gba_last_key` (el autor real) y `R[15]` de entrada al
bloque, y son **circulares** (el primer escritor no interesa: lo que mata es el
último — la tabla de IntrMain se copia correcta desde `0x081e9f98` y *después*
alguien la pisa).

(51) **El volcador `mw` estaba fijado a 5 rangos** (`for (int r=0;r<5;…)` con un
array de 10): al añadir ventanas de EWRAM no aparecían y el vacío se leía como
«ahí no hay nada». Los rangos nuevos no se emitían **sin avisar**. Arreglado con
`sizeof(rngs)/sizeof(rngs[0])`. Es la cuarta vez que el instrumento recorta
silenciosamente lo que miramos ((47), (49), (50), esta).
(52) **`wr` y `w1` filtran `a < 0x04000000`**: las escrituras a EWRAM
(`0x02xxxxxx`) eran invisibles, y buena parte de la noche se fue creyendo que
`0x06110000` «no lo escribía nadie». Los filtros de cada anillo deben estar
escritos junto al anillo (hecho ahora en el comentario de `bz`).
(53) **Canal nuevo `sz` = auto-validación obligatoria**: refere `gba_rw(0x0800039c)`
contra el valor conocido `0x03007438` por el mismo canal que se usa para medir.
Pasó (`sz PC=03007438 T=03007438 BLK=e3a03301 UNDEF=e3a03301`). Sin esto, la
regla §3.2 de la sesión de tarde se vuelve a violar en la siguiente tanda.
(54) **Cifras decimales escritas a mano**: resté `0x08000000` a `0x081e9f98` de
cabeza, saqué `132210792` y lo usé como offset — el valor real es `136224664`; el
equívoco se leyó como «la palabra 0x03007438 no existe en el ROM» (0 hits) cuando
sí está en `0x0800039c`. Las direcciones en cualquier snippet de diagnóstico:
**en hexadecimal y con el prefijo `0x`**.

### Correcciones de semántica del recompilador encontradas con el smoke (2026-10-20)
* **Paridad Thumb**: la instrucción Thumb vive en dirección PAR; el bit 0 de la clave
  es solo estado. Al liftar desde una semilla impar (`0x080003a5`, sitio de retorno
  legítimo de un BL Thumb) se empezaba a leer en `addr|1` y toda la trayectoria se
  decodificaba desplazada — el bloque salía `(dato)` vacío y el dispatcher la
  ejecutaba en bucle infinito **sin ejecutar nada** (15 frames "sanos", UNDEF=0,
  pantalla negra). Ahora `a` arranca en `addr` y solo el *address-instrumento*
  (`thumbAddr = addr|1`) lleva el bit T a `translateThumb`/`thumbFlow`.
* **Terminadores dinámicos sin siembra de caída**: `BX`/`POP{pc}`/`LDR pc` cortaban
  el bloque pero no sembraban la dirección siguiente, mientras que los terminadores
  *condicionales* sí. Es la dirección a la que el BIOS devuelve los SWI, y al no
  existir como bloque el dispatcher paraba. Sembrada en ARM y Thumb.
* **`gba_swi(num)` no sabía a qué devolver**: los ROM comerciales hacen `BL` a un
  envoltorio `SWI; BX LR` y no caen al instr+2. Ahora `gba_swi(num, addr)` ejecuta
  la convención del BIOS — salva CPSR→SPSR_svc, `R14_svc = addr + (T?2:4)` y, salvo
  SoftReset (que salta a su propia dirección de reinicio), cae en el **vector 0x18**,
  que el dispatcher atiende con `gba_bios_swi_return()` restaurando modo y PC.
* **Relocaciones ROM→IWRAM**: los bloques clonados conservaban direcciones ROM
  absolutas en el C emitido (`R[15] = 0x8000374u`), así que sus saltos internos
  apuntaban fuera del clon. Se remapea todo address-instrumento dentro de la región
  fuente por la delta de la relocación.
* Las semillas/relocaciones se declaran en **hex string**, no en decimal: escribir
  `0x03003580` a mano como `50349440` produce `0x03004580` y nada lo avisaba.

### Bugs de semántica BIOS/hardware cazados la tarde del 2026-10-20 (todos con evidencia)
(33) **La numeración SWI «corregida» esa misma mañana estaba corrida +1**: la tabla
real es 00 SoftReset / 01 RegisterRamReset / 02 Halt / 03 Stop / 04 IntrWait /
05 VBlankIntrWait / 13 Huffman (no OddFix). Verificado contra el texto verbatim de
GBATEK (archivo 2018), `hle-bios.s` de mGBA, `BIOS_SoftReset` de VBA-M y
`libagbsyscall.s` de pret/pokefirered — y con prueba física en el ROM: la pareja
`SWI 1; SWI 0` de `0x081e3bf4` y el wrapper `SWI 1; BX LR` solo tienen sentido con
RegisterRamReset devolviendo. El «bucle de SoftReset» y todo el cuento del RSB eran
síntoma de esto. La causa del error en cadena: **corregir contra una cita recordada
en vez del texto literal de la fuente**.
(34) **`gba_swi_enter` pisaba el R14 vivo del juego** con `R14_svc`: el `BX LR` del
envoltorio (que ES el punto al que el vector 0x18 devuelve) saltaba al propio
envoltorio — trazas `55000739` con clave inexistente `0x081e3bf2|T`. R14_svc vive
solo en `bank_r14[SLOT_SVC]`.
(35) **IF estaba anclado en `0x04000206` — zona «Not used» del mapa GBATEK — y sin
semántica W1C**: IF real es `0x04000202` write-1-to-clear; con el anclaje viejo el
ack de IRQ de los juegos se perdía y el propio `gba_raise_irq` se leía a sí mismo.
Ahora W1C en `gba_wb/wh/ww` (incluido el caso palabra 0x200: IE bajo + IF alto).
(36) **Timers anclados en `0x04000000+i*4`** (¡encima de DISPCNT/BGCNT!): el hook de
lectura devolvía el contador de timer al leer DISPCNT y los timers nunca arrancaban
desde las direcciones reales `0x04000100+i*4`. Corregido; por eso la audio-rate por
timer0/1 tampoco funcionó jamás (y nunca lo habíamos visto: el arranque no llegaba).
(37) **Tope del hook DMAxCNT_H en `0x040000F2`**: fabricaba canales 4/5 (base fuera
de la tabla DMA). El tope real es `0x040000DE`.
(38) GetBiosChecksum devolvía `0xEFCA8082`; GBATEK verbatim: **`BAAE187F`** (GBA/SP).
(39) **Terminadores dinámicos ARM sin siembra de retorno**: `armFlow` devuelve
`succ:[]` para `BX Rm`/`LDR→PC`/`LDM{PC}`/`MOVS PC`, y el idiom ARM de
«llamada por puntero» `PUSH {LR}; ADD LR,PC,#0; BX Rm` (medido en FireRed caller
`0x08000368`) devuelve a la instrucción siguiente del MISMO bloque — `0x08000374`
no existía como clave y el dispatcher paraba tras 278 353 bloques limpios
(pasada 100k, v1). Regla fina: el fallthrough de `BX Rm` se siembra en ARM solo
si el bloque construyó el enlace (`MOV/ADD Rd,PC` toca R14 o el propio Rm);
`LDR→PC`/`LDM{PC}`/`MOVS PC` y los `BX LR` de fin de función NO siembran (su
caída suele ser el pool; el retorno real ya lo levanta el `bl`/enlace del
llamante). La versión indiscriminada de la primera hora infló las unidades
+16 MB y provocó el crash de ISel de clang -O2 (u035/gbb_73441) que mató la v2.
En Thumb no se siembra: el retorno puede ser ARM y la clave sembrada decodifica
dato — el revert de la mañana fue legítimo ahí.
(46) **`CpuSet` (SWI 0x0B) con el bit 26 invertido**: GBATEK verbatim dice
«Bit 26 Datasize (0=16bit, **1=32bit**)» y nuestro `half = (cnt>>26)&1` ejecutaba
la rama de 16 bits precisamente cuando el hardware copia palabras. Corregido
(`word = (cnt>>26)&1`, ramas intercambiadas). Auditado al paso **`CpuFastSet`
(0x0C)**: contaba `cnt >> 5` sin enmascarar, o sea incluía los bits de control
como si fueran bloques → copias kilométricas; real: `((cnt>>16)&0x7F)*8`
palabras, siempre 32 bits, fill = bit 30.
(47) **El hook de lectura de palabra no comprobaba la región**: con `a` enmascarado
a 26 bits, `0x03007FFC` (REG_INTRT) cae en `0x0400010C` — alias de TM2CNT_L — y el
hook devolvía el contador de timer vivo en vez del puntero. El diagnóstico de
arranque mostraba cada frame un ficticio «salto pending a 0x0611xxxx» que no era
un salto. Añadida guarda `(a>>24) <= 0x0E` a los tres hooks de lectura (el de
byte tampoco la tenía). **Lección: un hook sin guarda de chip-select envenena
el instrumento con el que se está diagnosticando.**
(48) **`gba_swi_enter` enmascaraba el bit 0 de `R14_svc`** (`ret = (addr + (T?2:4)) & ~1u`).
Ese bit ES el modo del retorno. Sin él, el `BX LR` del envoltorio `SWI; BX LR`
volvía **en ARM a la mitad de la instrucción siguiente**, decodificando dato como
código ARM y devolviendo a claves sin levantar. Corregido a `addr + (T?3:4)`
conservando el bit. **Ojo con el historial de esta línea**: la primera versión del
comentario atribuía a este bug unas palabras concretas (`0x43002000`, `0x11930643`)
que se habían leído en IWRAM — resultado ser **artefacto del volcador de memoria
 buggy (bug (49))**, no datos reales. El mecanismo (retorno en modo/posición
equivocados) sí está confirmado por las trazas; la lista de «palabras garra» no.
Nota: el `& ~1u` de `gba_bios_swi_return` (caída al vector 0x18) sí es correcto —
el BIOS devuelve en ARM; quien respeta el bit es el `BX LR` del envoltorio.

### Bugs reales cazados y corregidos
(fase ARM: 9 previos — ver histórico)
(fase Thumb/diferencial): (10) máscara LDRH inmediata 0xF800→0xF000; (11) orden operandos
SUB THUMB.2 (Rd=Rs−Rn); (12) desplazamiento por registro con amount 0 debe preservar C
(núcleo ARM y Thumb); (13) ADD PC,PC hi-reg; (14) orden de ranuras POP.
(fase dispatcher/boot): (15) `gba_set_nz64` nunca existió en el núcleo — SMULL fallaba
al compilar ROM real; (16) sucesores BL Thumb registraban estado ARM (perdían el bit T);
(17) falta de siembra de puntos de retorno de BL (funciones no alcanzables);
(18) R15 no se mantenía durante bloques ARM (pipeline +8) — literales LDR/STR mal leídos;
(19) **PUSH invertía el orden de direcciones** (el registro de número más bajo va a la
dirección más baja, STMDB); (20) zipalign fallaba si `app-final.apk` existía;
(21) `size_t` en freestanding; (22) dependencias de libm (`cos/sin/atan`) sustituidas por
implementaciones propias para no depender de símbolos sin resolver en el `.so`.
(fase infraestructura de pruebas 2026-10-20): (23) **QEMU huérfano que se come un
núcleo**: el `SYS_OPEN` del vuelco de framebuffer devuelve `-1` en qemu-system
(los ops de fichero están restringidos a ring 0, también con `userspace=on`) y el
harness escribía contra ese handle inválido → **la VM se cuelga y quema CPU hasta
el timeout de 90 min**; el `try/catch` que silenciaba el borrado de
`qemu_live.log` hacía además que se leyera el log de otra ejecución (RESULT
«validado» falso). Ahora el vuelco va por `SYS_WRITE0` (el único canal que
funciona) y un log sin poder borrarse aborta con aviso. (24) el ROM se embebía
como base64 en `smoke.c` (23 MB de literal que clang debía lexicar + un ELF de
86 MB) y se decodificaba **dentro del huésped** con `b64d()`, que hace una
búsqueda lineal de 64 entradas por carácter (~700 M de iteraciones); sustituido
por `-device loader,force-raw=on` que carga el ROM crudo en RAM (nota: los
argumentos de `-device` no admiten espacios → el ROM se copia a
`smoke_out/rom.bin`). (25) `boot_test.js` compilaba las 50 unidades en serie, sin
caché y repitiendo el trabajo de `rom_smoke.js`.

### BUG RESUELTO #1 — «el código solo funciona a -O0» era el arranque del harness

Síntoma: `boot_test.js` pasaba a `-O0` y se colgaba a `-O1`/`-O2` (sin llegar a
completar un frame), con las unidades o con `gba_runtime.c` optimizados por
separado. Parecía UB del C generado; **no lo era**. Medido con el monitor de
QEMU (`-monitor tcp:` + `info registers`) y `-d int`:

| Dato | Valor | Qué significa |
|---|---|---|
| PC del huésped colgado | `0x200` | tabla de vectores de EL1 (VBAR=0), bucle de excepciones |
| excepción | `Undefined Instruction` en bucle | se ejecuta la propia tabla de vectores |
| primera causa (a `-O1`) | `ESR=0x96000061`, `FAR=0x50080e8c` | **Data Abort por Alignment fault** en un `str x10` (64 bits) sobre dirección alineada solo a 4 |
| primera causa (con `-mstrict-align`) | `ESR=0x1fe00000` (EC=0x07) | **acceso FP/SIMD atrapado**: clang vectoriza con NEON y el harness no habilita el FPU |

Causa raíz, dos huecos del *setup bare-metal* del harness, no del compilador:

1. El harness entra en **EL1 con el MMU apagado** → un acceso desalineado de 64
   bits es un *alignment fault* (en Android, con MMU activo, sería legal). A `-O1`
   clang fusiona parejas de `uint32_t` adyacentes (`R[]`, `CPSR`, los globales del
   dispatcher) en accesos de 64 bits.
2. `CPACR_EL1.FPEN` vale 0 en reset → **cualquier instrucción NEON atrapa**. A
   `-O1+` clang vectoriza el PPU/lazos del runtime.

Al atrapar, la tabla de vectores no tiene handler y el huésped se come su propio
vector para siempre, consumiendo un núcleo (de ahí la impresión de «malcompilación
lenta»).

Corrección:

* `-mstrict-align` en las flags de compilación de las pruebas (`ccache.js`,
  `run_semantic.js`). Solo hace el binario de prueba más conservador: en Android
  esos accesos son legales, así que no cambia el comportamiento validado.
* Habilitar FP/SIMD en `_start` de los tres harness (`mov x0,#0x300000; msr
  cpacr_el1,x0; isb`) — `boot_test.js`, `rom_smoke.js`, `gen_vectors.js`.
* Las pruebas corren ahora a **`-O2`, el mismo nivel que el APK**, así que lo que
  se valida offline es lo que corre en dispositivo.

Prueba: `boot_test` OK a `-O2` (`R0=0x0A00`, `R4=0x08000308`, 6 frames) ·
`rom_smoke` RESULT + `fb.png` a `-O2`.

Pendiente si se quiere fidelidad total: montar mesas de páginas e identificar
mapeo en `_start` (MMU on) para poder quitar `-mstrict-align`.

---

## Tareas pendientes (orden recomendado)

1. **Arranque de FireRed hasta pantalla de título** — 🟡 sin UNDEF en la pasada
   grande, pero el arranque no pasa del lazo `0x08000320` (IntrMain del juego) ↔
   clon IWRAM. **Causa raíz acotada la noche del 2026-10-20** (ver el §nuevo de
   arriba y `docs/SESION_2026-10-20-NOCHE.md` §4):
   (a) **por qué el clon `0x03003580` corre con T=1** — candidatos: un `bl` del
   clon mal remapeado, la siembra de `bx r0` del bloque `0x08000320`, o el retorno
   del thunk BIOS; comprobar además que el clon **no escribe dentro de sí mismo**
   comparando `mw 0x03003640..` contra `mw 0x08000740..`;
   (b) decidir qué hacer con `gba_intr_dispatch_guard` (muleta, hoy sin disparar);
   (c) cuando el arranque active DISPCNT, mirar `fb.png` (con DISPCNT=0080h el
   blanco es LEGAL en arranque, no un bug de PPU);
   (d) **Nivel 1 + Nivel 2** — con limpieza de `tools/tests/cache|obj` porque se
   tocó `gba_runtime.h`.
2. **Prueba en dispositivo real** (Nivel 4): prohibida por el usuario hasta tener
   producto verificado offline. `adb install` + ver arranque de FireRed.
3. PPU fino: ventanas, mosaics, blending, hblank IRQ; verificar precisión affine
   (BgAffineSet/ObjAffineSet) y direccionamiento 1D/2D de tiles OBJ.
4. Save: EEPROM 8/16K (SPI por patrones de lectura).
5. APU: PSG (ch1-4) y mezcla con Direct Sound.
6. Cobertura: subir `RECOMP_BLOCKS` del build del APK cuando el smoke valide en
   100 000 (mismo criterio que en (1)).
7. SWIs BIOS que faltan (TODOs honestos en el switch): 13 Huffman, 14-18 RL/Diff,
   25 MultiBoot, 26 HardReset, 27 CustomHalt.
8. `gba_goto`/`helperARM` obsoletos + `gba_recomp_restart_entry` (hoy muerta):
   limpiar API una vez validado el dispatcher.

## Limitaciones conocidas (honestidad de la implementación)
- Sin BIOS original: los SWIs están reimplementados en C; la entrada de excepción
  emula IntrMain saltando al callback INTRT del juego (convenio comercial GBA).
- IRQ de hblank/vcount no modeladas (solo vblank + timers + DMA + SWI).
- La verificación pixel-perfect del PPU y del save Flash requiere dispositivo.
- `gba_swi_wait` tiene un tope duro de 600 frames para no colgar si no llegan IRQ.
- Semihosting en `qemu-system` (bare-metal, QEMU 11.1): **no hay ops de fichero**.
  Sondeado en `tools/tests/semi_probe.c`: `SYS_OPEN` devuelve `-1` en los 12 modos
  (con y sin `userspace=on`); `SYS_WRITE` sobre los handles 1/2 devuelve la longitud
  pero descarta los bytes; `SYS_WRITE0` (0x04) es el único canal utilizable y
  `SYS_EXIT` (0x18, razón 0x20026) sí termina la VM (con exit code 1).
- Los argumentos `-device` de QEMU no admiten espacios: de ahí la copia del ROM a
  `smoke_out/rom.bin` (el nombre del FireRed lleva espacios).
- Matar el script de prueba **no** mata la VM (`TaskStop`/Ctrl-C deja `qemu-system-aarch64.exe`
  vivo consumiendo un núcleo). Comprobar con `tasklist | grep -i qemu`.

---

## Log de cambios

| Fecha | Cambio | Prueba |
|---|---|---|
| 2026-10-18 | Toolchain, pipeline apkc, ROM analizada, recomp base, AGENTS/PROGRESS | build exit 0 |
| 2026-10-18 | Núcleo `gba_ops.h`, modelo `arm_ref.js`, harness diferencial QEMU | 10000/10000 |
| 2026-10-18 | Familias memoria/ramas ARM con 9 bugs corregidos | differential 0 fail |
| 2026-10-18 | **Desensamblador + transpilador Thumb completos** + `gba_cmpv`; layouts verificados (llvm probe, clang arm7tdmi, qemu t16.decode, GBATEK) | xcheck 54382 codificaciones |
| 2026-10-18 | **Diferencial Thumb** (`evalThumb` + 18 buckets) | **10000/10000 pass** |
| 2026-10-18 | **F1 Dispatcher**: `recompiler.js` BFS multi-bloque (ARM+Thumb, semillas de punteros + retornos de BL, pipeline R15 por instrucción, tabla ordenada, quantum por frame); hooks `gba_hw_advance/vblank`; `-O2 -fno-lto` (clang tardaba >10 min con -O3+LTO); `RECOMP_BLOCKS=5000` | build exit 0, `.so` AArch64, ROM real compila |
| 2026-10-18 | **F2 Bancos/interrupciones + BIOS**: bancos R8-12/SP/LR por modo, SPSR, MRS/MSR reales, retorno `MOVS PC` (`gba_dp_exc`), entrada IRQ por IntrMain emulado (INTRT), SWIs BIOS (Div/Sqrt/CpuSet/LZ77/BitUnpack/affine/waits…) | boot_test: loop+SWI+bx lr OK |
| 2026-10-18 | **F3 PPU**: BG regular + affine (modos 0-2), modo 5, sprites OAM (tamaños, rotación, 16bpp, prioridad), resolución de empates BG/OBJ | compila; pendiente visual en disp. |
| 2026-10-18 | **F4 DMA+timers**: tick de ciclos por bloque, prescalers, overflow+IRQ, encadenamiento, DMA por inmediato/vblank/timer, hooks IO de registro | boot_test sin undef |
| 2026-10-18 | **F5 Save**: SRAM + protocolo Flash 128K + ID, persistencia `files/firmware.sav` vía JNI (EEPROM TODO documentado) | hook + flush por frame |
| 2026-10-18 | **F6 Audio**: FIFO A/B anular, consumo por timer, rate por reload, `nativeDrainAudio` + AudioTrack Java | compila; pendiente audición |
| 2026-10-18 | **F7 Input**: D-pad, A/B, L/R, Start/Select multitouch en MainActivity | compila |
| 2026-10-18 | **boot_test.js** (prueba de integración end-to-end bajo QEMU con dispatcher real) | **BOOT TEST OK** |
| 2026-10-18 | Re-verificación completa: differential 10000/10000, xcheck, Nivel 1+2 tras cambios | build exit 0, `.so` AArch64 |
| 2026-10-18 | **Fix instalación en dispositivo**: `build.bat` alineaba tras firmar (zipalign strips v2 → `INSTALL_PARSE_FAILED_NO_CERTIFICATES`); orden correcto alinear→firmar→`apksigner verify`; manifest sin `uses-sdk` → `INSTALL_FAILED_DEPRECATED_SDK_VERSION`; añadido min24/target34 + versionCode/versionName | `apksigner verify` v2+v3 OK; `aapt2 badging` muestra sdk 24/34, versionCode 1 |
| 2026-10-18 | **Build incremental**: recompiler emite `units/uXXX.c`+`master.c`; `compile_units.ps1` compila en paralelo (6-8 jobs) con caché MD5 y enlaza `.o`; link con target aarch64 y response-file de rutas con `/`. Nivel 4 parcial en dispositivo: el juego ejecuta (~720k bloques/s, 0 undef hasta cobertura) pero pantalla aún oscura | build 25 s sin cambios; 47 ficheros ~6 min primera vez |
| 2026-10-18 | **Interworking ARMv4T corregido** (caza en dispositivo + boot test extendido): `LDR/LDM→PC` desde ARM y `POP {…,pc}` copian bit0 del valor a T (antes se ignoraba → el juego saltaba a código ARM "creyéndose Thumb" y el dispatcher paraba). Añadido `gba_last_key` al dispatcher y caso pop-pc-par al synth del boot test | boot_test OK (marcador ARM 0x0A00 alcanzado) |
| 2026-10-18 | Nuevo `tools/tests/rom_smoke.js`: **verificación offline con el ROM real** — ejecuta N frames del dispatcher+runtime bajo qemu-aarch64, vuelca framebuffer por semihosting y genera `smoke_out/fb.png` para inspección visual sin dispositivo | en ejecución |
| 2026-10-20 | **BUG ABIERTO #1** *(→ cerrado el mismo día, ver las 2 filas siguientes; nunca fue un bug del recompilador)*: el código recompilado y `gba_runtime.c` parecían funcionar solo a `-O0`; a `-O1` el dispatcher no completaba un frame (probado en 4 variantes mixtas) | `-O0`: boot_test OK · `-O1`: colgado (sin FINAL) |
| 2026-10-20 | **Cazado el QEMU que freía el portátil**: escribir contra el handle `-1` que devuelve un `SYS_OPEN` denegado **cuelga la VM** (quemaba un núcleo hasta el timeout de 90 min). Vuelco de framebuffer movido a `SYS_WRITE0` + guardia de log y aviso de QEMU huérfano | `semi_probe.c` (medido) · smoke termina solo y escribe `fb.raw` de 76800 B |
| 2026-10-20 | **Modo eco** (`tools/eco.js`): prioridad/afinidad heredadas, clang a 2 jobs, `-accel tcg,thread=single`, timeouts escalados con techo. `compile_units.ps1` también lo entiende | boot_test OK en eco · differential 300/300 en eco |
| 2026-10-20 | **`tools/tests/ccache.js`**: compile paralelo con caché compartida (espacio por flags y por hash del fuente) sustituyendo los `Start-Job`; `boot_test.js` ya no recompila 215 MB en serie | `[cc] 4 cacheadas, 0 a compilar` en segunda pasada |
| 2026-10-20 | **ROM por `-device loader`** en rom_smoke: `smoke.c` de 23 MB → 2,6 KB, ELF de 86 MB → 0,7 MB y eliminadas ~700 M de iteraciones de base64 dentro del huésped | RESULT+fb.png OK a 1200 bloques |
| 2026-10-20 | **BUG RESUELTO #1 cazado de raíz** (no era malcompilación): el harness arranca en EL1 con MMU off y FPU deshabilitado → `-O1+` abortaba por *alignment fault* (`ESR=0x96000061`, `str x10` a 4 bytes de alineación) y por *FP trapped* (`EC=0x07`), cayendo en la tabla de vectores (`PC=0x200`). Fix: `-mstrict-align` + `msr cpacr_el1` en `_start` de los 3 harness. Diagnóstico con monitor TCP de QEMU + `-d int` | boot_test OK a **-O2** · smoke OK a -O2 · differential 300/300 |
| 2026-10-20 | **Las pruebas pasan a `-O2`**, el mismo nivel que el APK: ya se valida offline exactamente lo que corre en dispositivo | flags en `ccache.js` (`GBA2APK_TEST_O` para cambiarlo) |
| 2026-10-20 | **Instrumentación de fases** (`tools/chrono.js`) + `recompiler.js` no reescribe los .c idénticos (poda los obsoletos, que era lo que obligaba al `rmSync`) + `compile_units.ps1` con pool de clang directo en vez de `Start-Job` | mtimes estables en 2ª pasada · `[ps] OK 2 compilados en 3.8 s` · build LISTO |
| 2026-10-20 | **Línea base de tiempos** medida (cobertura total, -O2, eco): compilar 28 m · recompilar 22 s · **qemu 3,2 s** · enlazar 2,3 s. Refuta la hipótesis de que TCG dominaba; descartado afinar `tb-size` | tabla «Costes medidos» arriba |
| 2026-10-20 | **Sello de generación en `recompiler.js`** (`units_stamp.json`): no re-genera los 215 MB de C si ROM y tope de bloques no cambian, y poda los `.c` obsoletos. Pasada warm de `rom_smoke`: **29,0 s → 9,1 s** | 2 pasadas, mismo RESULT · `tools/generated/recompiled.c` obsoleto borrado (2×51 MB) junto a restos de pruebas |
| 2026-10-20 | **Numeración de SWIs corregida**: la tabla de `gba_swi` estaba corrida -1 (SoftReset en 0x00 en vez de 0x01, VBlankIntrWait en 0x05 en vez de 0x04, Stop en 0x03 en vez de 0x05). Un ROM real que llamaba a SoftReset ejecutaba otro servicio. El boot test no lo pillaba porque su synth usa SWI 6 = Div, que por azar caía en el sitio correcto | GBATEK (`SWI 02h (GBA) — Halt`) + trazas de FireRed (0x01 al arranque, 0x0B copiando a IWRAM) |
| 2026-10-20 | **Convención de retorno del BIOS implementada**: `gba_swi(num, addr)` salva CPSR→SPSR_svc, pone `R14_svc = addr + (T?2:4)` y cae al vector 0x18, que el dispatcher atiende con `gba_bios_swi_return()` restaurando modo y PC. FireRed usa el patrón `SWI; BX LR`, así que el SWI necesita la dirección de instrucción | boot_test OK · smoke con 15 frames |
| 2026-10-20 | **SoftReset ya no cae al `BX LR` del juego**: el reset borra R14, el envoltorio `SWI 1; BX LR` saltaba a 0x00000000 (medido con la traza de clave indefinida). Se señaliza con `gba_reset_requested`, consumida por el dispatcher **después** de `b->fn()` (antes de la llamada se saltaba el bloque estropeado) | FireRed: 15 frames, `UNDEF=0`, 443 520 bloques |
| 2026-10-20 | **Corte de bloque en objetivos de rama** (`branchTargets`): un `b`/`bne`/`bl` puede apuntar al interior de otro bloque (medido: el lazo `bne 0x224` dentro de 0x220..0x226); al volver por la rama el dispatcher pedía una clave inexistente. Dos bugs propios cazados al implementar esto: sembrar la caída de un `BX` (que no informa estado) creaba claves fantásticas que decodificaban código ARM como Thumb, y un filtro de paridad Thumb mal fundamentado descolocaba medio word todos los BL de 32 bits — ambos reverts | boot_test OK (`R0=0x0A00`, `R4=0x08000308`, 13 bloques) |
| 2026-10-20 | **`docs/BIOS_CONVENCIONES.md`** — referencia de hechos verificados (tabla SWI, retorno de BIOS, SoftReset/RSB, autocaída IWRAM, tabla de trazas, costes medidos), enlazada desde AGENTS.md §5 | documento |
| 2026-10-20 | **REVERT de la fila «Numeración de SWIs corregida» de arriba**: esa corrección estaba corrida +1 (se apoyó en una cita recordada de GBATEK, no leída). La tabla real, verificada contra el texto verbatim del archivo 2018 + `hle-bios.s` (mGBA) + `BIOS_SoftReset` (VBA-M) + `libagbsyscall.s` (pret/pokefirered): **00 SoftReset, 01 RegisterRamReset, 02 Halt, 03 Stop, 04 IntrWait, 05 VBlankIntrWait, 13 Huffman** (no OddFix). Las filas «SoftReset ya no cae al BX LR» y «el único bloqueador es el RSB» eran síntomas de este error, no hechos | trace 57000001 R0=0xFF + wrapper físico `SWI 1; BX LR` + pareja `SWI 1; SWI 0` en 0x081e3bf4 |
| 2026-10-20 | **Reescritura del bloque BIOS en `gba_runtime.c`**: RegisterRamReset completo (bits 0-7, DISPCNT=0080, IWRAM hasta 0x7DFF exacto, SIO→RCNT=8000, FIFOs/timers), SoftReset verbatim (flag [0x03007FFA] antes del borrado, SP 3007F00/FA0/FE0, SYS+I/F mask, R0-R12=0), IntrWait/VBlankIntrWait reales (flag BIOS [0x03007FF8], IME forzado, descarte r0=1, auto-limpieza al volver), Halt/Stop; GetBiosChecksum→BAAE187F | boot_test OK · smoke 40k: bucle eliminado |
| 2026-10-20 | **Bug (34)**: `gba_swi_enter` ya no pisa `R[14]` vivo — el `BX LR` del envoltorio es el retorno del vector y necesita el link del juego (R14_svc vive solo en su banco) | smoke: de `UNDEF` en `0x081e3bf2` (3 bloques) a 278 353 bloques |
| 2026-10-20 | **Anclajes IO corregidos contra el mapa GBATEK verbatim**: IF→`0x04000202` **con W1C** (estaba en 0x206, «Not used»; raise usa io16 crudo), timers→`0x04000100+i*4` (estaban encima de DISPCNT/BGCNT; DISPCNT/DISPSTAT/VCOUNT/DMA/FIFO/A0 confirmados correctos), tope DMAxCNT_H→`0x040000DE` (fabricaba canales 4/5) | compilación + smoke; gba_check_irq lee la IE/IF reales |
| 2026-10-20 | `iw_parse.js`: interpreta claves indefinidas `0x55` (con base inferida del bloque previo) y numera los SWIs según la tabla real; doc de `gba_runtime.h`/`AGENTS.md` actualizados al modelo 00/01 (el mito RSB queda documentado como mito en BIOS_CONVENCIONES §3.2) | parsea el log nuevo |
| 2026-10-20 | **Parada a petición del usuario** (portátil sufriendo): la pasada `SMOKE_BLOCKS=100000` se detuvo a 10/31 unidades compiladas. Estado a salvo: sello en 100k, caché con lo compilado, sin QEMU huérfano. **No reanudar nada pesado sin avisar**; el siguiente paso es lanzar esa pasada (reanuda de caché) y después Nivel 1+2 | `tasklist` limpio |
| 2026-10-20 | **Bug (46)**: `CpuSet` con el bit 26 invertido (GBATEK: 0=16bit, **1=32bit**) y `CpuFastSet` contando `cnt>>5` sin enmascarar (incluía los bits de control); real = `((cnt>>16)&0x7F)*8` palabras | smoke -O0 térmico: UNDEF=0, arranque avanza sin corromper las copias |
| 2026-10-20 | **Bug (47)**: los tres hooks de lectura no comprobaban el chip-select → `0x03007FFC` (INTRT) era alias de `0x0400010C` (TM2CNT_L) y devolvía el contador de timer. El «salto pending a 0x0611xxxx» de la tarde era **artefacto del instrumento** | trazas `hw` ahora coherentes (INTRT = `0x03003580`) |
| 2026-10-20 | **Bug (48)**: `gba_swi_enter` enmascaraba el bit 0 de `R14_svc` (que ES el modo de retorno) → los envoltorios `SWI; BX LR` devolvían en ARM a mitad de instrucción y el lifter fabricaba bloques fantasma que inyectaban su propio decodificado en IWRAM | desaparece el bloque fantasma `0x080003b0`(ARM); el arranque recorre entry→loader→KEYINPUT→IntrMain |
| 2026-10-20 | Instrumentación de arranque consolidada en `rom_smoke.js`: canales `tr`/`rd`/`wr`/`w1`/`mw`/`cps` por el canal hex8 fiable; anillos **circulares** con `gba_last_key` como autor; volcador de bytes eliminado (bug (49)); `R[15]` ya no se usa para identificar bloques (bug (50)) | 6-8 frames en ~25-90 s en modo térmico |
| 2026-10-20 | **Hallazgo abierto**: la tabla de IntrMain se copia **correcta** desde `0x081e9f98` (autor trazado) y después el propio IntrMain del ROM la sobrescribe con callbacks cuyo puntero vale `0x06110000`/`0x06110001` — valor que no existe como palabra en el ROM. Por ahí el arranque no avanza (DISPCNT=0x0080, fb 1 color, cierre de frame en modo IRQ) | evidencia en `qemu_live.log`, canal `w1` |
| 2026-10-20 (noche) | **Causa raíz del muro acotada**: el IntrMain del juego (`0x08000248`, clonado a `0x03003580`) despacha `[[0x03007438]+0x10]+r12`; ese global **no se inicializa en nuestra corrida** (vale 1, puesto por el propio blob) → callback salvaje. Y la clave indefinida real es `0x030035FF` **con T=1 en modo SYS**: el clon IWRAM corre en Thumb y se come su pool (`0x03003640-0x0300367c`). El hilo principal sí progresa (68 claves) | canales nuevos `bz`/`w2`/`sz` + `llvm-objdump` sobre ELFs sintéticos (`mkelf.js`) |
| 2026-10-20 (noche) | Instrumentación: `bz` (base IntrMain + R12/CPSR), `w2` (permanente, autores de la base), `rd` ampliado a EWRAM, `sz` (auto-validación), `mw` ya no recorta a 5 rangos (bugs (51)-(54)) | `sz` refiere el valor conocido; ventanas de EWRAM/IWRAM volcadas |
| 2026-10-20 (noche) | **Fix NO activo**: `gba_intr_dispatch_guard` (runtime + dispatcher en `master.c`) — rechaza despachar callbacks sin código posible y devuelve por SPSR_irq→centinela 0x139. Tres variantes, ninguna disparó (la condición correcta es SYS **con T=1**, que es el bug a arreglar). Queda como muleta hasta decidir | 3 pasadas térmicas: RESULT idéntico `BLK=0xc749 UNDEF=0` |
| 2026-10-20 (noche) | **Nivel 1 sigue pendiente** y además: se tocó `gba_runtime.h` (declaración del guard) y ccache no hashea cabeceras → para el build del APK limpiar `tools/tests/cache` y `tools/tests/obj` | sin correr (hours/calor) |
