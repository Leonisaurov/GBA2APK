# docs/BIOS_CONVENCIONES.md — referencias de la máquina GBA que el runtime debe cumplir

Este documento recoge **hechos verificados** sobre el hardware/BIOS que en este proyecto
se descubrieron a base de fallos. Va aparte de `PROGRESS.md` porque son datos de
referencia, no estado del proyecto: si algo vuelve a fallar, mirar aquí primero.

Cada afirmación lleva su evidencia entre paréntesis.

---

## 1. Numeración REAL de las llamadas al BIOS (SWI)

El BIOS de GBA numera sus SWI **así** (tabla GBATEK verbatim, archivada 2018 y
contrastada palabra por palabra el 2026-10-20 contra las dos reimplementaciones
de referencia — mGBA `src/gba/hle-bios.s` (swiTable comentada `@ 0x00…`) y VBA-M
`src/core/gba/gba.cpp` switch de `CPUSoftwareInterrupt`; las tres coinciden):

| SWI | Servicio | Notas |
|---|---|---|
| **0x00** | **SoftReset** | **no devuelve** (ver §3) |
| **0x01** | **RegisterRamReset** | **SÍ devuelve**; los ROM lo usan AL ARRANQUE con R0=0xFF |
| 0x02 | Halt | espera IRQ |
| 0x03 | Stop | |
| 0x04 | IntrWait | espera el flag BIOS [0x03007FF8] (ver §3.5) |
| 0x05 | VBlankIntrWait | = IntrWait(r0=1, r1=1) |
| 0x06 | Div | r0/r1 → cociente, resto |
| 0x07 | DivArm | divisor en r0 |
| 0x08 | Sqrt | |
| 0x09 | ArcTan | |
| 0x0A | ArcTan2 | |
| 0x0B | CpuSet | **los ROM lo usan para copiarse código a IWRAM** |
| 0x0C | CpuFastSet | bloques de 8 palabras |
| 0x0D | GetBiosChecksum | devuelve **BAAE187Fh** (GBATEK; no EFCA8082) |
| 0x0E | BgAffineSet | |
| 0x0F | ObjAffineSet | |
| 0x10 | BitUnpack | |
| 0x11 | LZ77UnCompWram | |
| 0x12 | LZ77UnCompVram | |
| 0x13 | **HuffmanUnComp** | «OddFix» es SWI de MGBA/GB-Player, NO de GBA |
| 0x14/0x15 | RLUnComp W/V | |
| 0x16/0x17/0x18 | Diff8/Diff8V/Diff16 | |
| 0x25 | MultiBoot | |
| 0x26 | HardReset | reboot completo |
| 0x27 | CustomHalt | |

> **Error histórico doble de este proyecto**: primero la tabla estuvo corrida
> **-1**; una sesión la «corrigió» corriendola **+1** (SoftReset a 0x01,
> IntrWait a 0x03, VBlankIntrWait a 0x04, Stop a 0x05, OddFix a 0x13) apoyándose
> en una cita de GBATEK recordada de memoria, no leída. Con esa tabla, el
> `SWI #1` de arranque de FireRed — que es **RegisterRamReset(0xFF)** y
> **devuelve** — se ejecutaba como SoftReset: bucle de re-arranque eterno con
> UNDEF=0 y pantalla negra, diagnóstico erróneo incluido (§3). Lección escrita
> con sangre: **nunca «corregir» contra la memoria de una doc; contra su texto
> literal**. El ancla que sí vale: GBATEK documenta «SWI 02h (GBA) — Halt» y
> tanto mGBA como VBA-M tienen Halt en 0x02, SoftReset en 0x00 y
> RegisterRamReset en 0x01.

---

## 2. Convención de llamada/retorno de un SWI

El BIOS, al recibir `SWI nn`:

1. salva `CPSR → SPSR_svc`;
2. pone `R14_svc = dirección_de_la_instrucción + 4` (ARM) o `+ 2` (Thumb);
3. ejecuta el servicio;
4. salta al **vector 0x18** (SWI return), que restaura `CPSR ← SPSR_svc` y `PC ← R14_svc`.
   El retorno recupera el **estado del llamante** (T incluido), no entra en ARM.

Consecuencias para un recompilador estático:

* `gba_swi()` **necesita la dirección de la instrucción**, no solo el número.
  Por eso la firma es `gba_swi(uint32_t num, uint32_t addr)`.
* Los ROM comerciales **no caen** a la instrucción siguiente: el patrón universal es
  el envoltorio `SWI nn; BX LR` llamado por BL. El vector 0x18 devuelve **al `BX LR`
  del envoltorio**, y ese BX LR se ejecuta con **el R14 del juego** (el link del BL),
  no con R14_svc. Medido (2026-10-20): si el emulador escribe R14_svc en el R14 vivo
  (`R[14] = ret`), el BX LR del envoltorio salta al `ret` — una dirección **dentro del
  propio envoltorio**, parcial, sin bloque — trazas `55000739 08000320` con la clave
  inexistente `0x08000738|T`. En C: **no pisar `R[14]` en `gba_swi_enter`**; R14_svc
  vive solo en `bank_r14[SLOT_SVC]` (para el camino del vector, bloque que acaba en SWI).
* El bit 0 de la clave del dispatcher **no** indica alineación de instrucción: indica
  el estado T. Un `BX LR` que regresa a `LR = 0x080003a5` pide la clave `0x080003a5`,
  que es una clave legítima **aunque no sea un límite de instrucción**. No se puede
  filtrar por `addr & 1`.
* **SWI 0x00 (SoftReset) es la excepción**: no usa el vector; salta a su propio
  destino de reinicio (§3). Un envoltorio `SWI 0; BX LR` nunca ejecuta su BX LR.

---

## 3. SoftReset (0x00) y RegisterRamReset (0x01) — texto verbatim, no folclore

### 3.1 El hecho que abrió el bucle de arranque

El envoltorio de FireRed en `0x081e3bf0` es:

```
0x081e3bf0:  SWI #1          ; ← RegisterRamReset(0xFF), NO SoftReset
0x081e3bf2:  BX LR           ; sí se ejecuta: el servicio devuelve
```

Con la numeración de §1 mal corrida +1, ese `SWI 1` se ejecutaba como SoftReset y el
juego re-entraba en su entry para siempre (medido: 15 frames, UNDEF=0, 443 520
bloques, framebuffer uniforme). Con la numeración real, el servicio limpia la
máquina, **devuelve** por el `BX LR` del envoltorio y el arranque continúa: los
mismos 40 000 bloques pasaron de 3 a 278 865 bloques ejecutados y el juego llegó
a instalar su IntrMain (`INTRT=0x030035xx` visible en trazas).

### 3.2 SWI 00h — SoftReset (GBATEK verbatim + mGBA `hle-bios.s` + VBA-M
`BIOS_SoftReset` + pret/pokefirered `libagbsyscall.s` + emibios + GBARunner2 +
reensamblado del BIOS real — workflow de investigación 2026-10-20)

* **Ignora R0** — los bits de limpieza son de RegisterRamReset (§3.3), no de
  SoftReset. GBATEK no le lista parámetros. (Otro invento de la doc anterior:
  «`R0 & 0x10` omite la limpieza de registros» — 0x10 es *limpiar OAM* en
  RegisterRamReset; ninguna fuente respalda ese bit para SoftReset.)
* **No devuelve.** Limpia `[0x03007E00..0x03007FFF]` (pilas, flag multiboot,
  INTRT, flag BIOS — todo el bloque alto), pone R0-R12 a 0 y los SP por modo
  **SYS=0x03007F00, IRQ=0x03007FA0, SVC=0x03007FE0**, con LR/SPSR de IRQ y SVC
  a 0; entra en modo SYS ARM con I/F enmascarados (VBA: 0x1F+disabled; mGBA asm
  termina en USR por `MOVS PC,LR` con SPSR=0 — irrelevante: el juego re-programa).
  *Discrepancia anotada, sin resolver:* el reensamblado del BIOS real
  (camthesaxman/gba_bios) limpia 0x2800 bytes vía el alias `0x03FFFFxx`
  (≡ `[0x03005800..0x03007FFF]` con la máscara de IWRAM), no 0x200; todos los
  emuladores de referencia limpian 0x200 y con eso los ROM arrancan — aquí se
  sigue a los emuladores.
* **El destino es el flag byte `[0x03007FFA]` («Soft Reset Re-entry Flag», GBATEK),
  leído ANTES de borrarse**: `00h → 0x08000000 (ROM)`; **cualquier valor
  01h-FFh** (no solo bit0) `→ 0x02000000 (EWRAM, imagen multiboot)`. Se entra
  **en ARM** en ambos casos. Como el borrado cubre el propio flag, tras un
  SoftReset el siguiente vuelve a ROM — las implementaciones leen el flag
  primero exactamente por eso («must be done before init», GBARunner2).
* IO **no** se resetea (eso es RegisterRamReset).
* **El mito RSB**: la sesión anterior documentó que «el BIOS salta a lo que
  encuentre en `[0x03007F00]`». Falso en las dos acepciones: (a) `0x03007F00` es
  simplemente el SP de SYS tras el reset — el selector real es el **byte**
  `0x03007FFA` con dos destinos fijos; (b) **ninguna** implementación consultada
  (mGBA, VBA-M, meteor, emibios, GBARunner2, ez-me, reensamblado del BIOS) lee
  `[0x03007F00]` como puntero. La leyenda de la «carga del secundario en IWRAM»
  nació de ejecutar `SWI 1` (RegisterRamReset) como SoftReset; no hay que
  declarar ninguna relocación de «cargador secundario» para cerrar el ciclo.
* **Prueba física en este ROM**: la pareja `SWI 1; SWI 0` del envoltorio de
  FireRed en `0x081e3bf4..0x081e3c02` (`IME=0; MOV SP,#0x03007F00; SWI 1; SWI 0`)
  es la **única** de los 16 MB — idéntica al `RegisterResetSpecial` de
  pret/pokefirered. Solo tiene sentido con la numeración correcta: Reset(1)
  devuelve, Reset(0) no.

### 3.3 SWI 01h — RegisterRamReset (GBATEK verbatim; nombres de bits:
pret/pokefirered `include/gba/syscall.h` — `RESET_EWRAM 0x01 … RESET_ALL 0xFF`)

* Resetea registros/RAM según R0 **y SIEMPRE pone `DISPCNT=0080h`** (pantalla
  en blanco, sea cual sea R0 — a la entrada y otra vez al final).
* Bits: 0 EWRAM 256K · 1 IWRAM **`0x03000000..0x03007DFF` exactamente** (0x7E00
  bytes; excluye los últimos 200h, donde vive el estado del BIOS) · 2 PAL ·
  3 VRAM · 4 OAM (a ceros, no desactiva OBJ) · 5 SIO (a modo propósito
  general: RCNT=8000h) · 6 sonido · 7 todos los demás registros.
  Orden del BIOS real: otros IO → sonido → SIO → EWRAM → PAL → VRAM → OAM →
  IWRAM al final (emibios).
* Bug del BIOS documentado por nocash: destruye los LSB de SIODATA32 aunque
  bit5 esté claro.
* FireRed lo llama con **R0=0xFF** en sus primeras ~15 instrucciones: limpia
  todo y sigue. Cualquier ROM hace lo mismo: si el framebuffer sale negro
  durante el arranque, **es RegisterRamReset**, no un fallo de PPU.

### 3.4 Direcciones fijas del BIOS en lo alto de IWRAM (preservadas por SWI 01h,
borradas por SWI 00h):

| Dirección | Contenido |
|---|---|
| `0x03007E40`/`0x03007FA0` | SP SYS / SP IRQ que FireRed pone en su entry |
| `0x03007F00`/`0x03007FE0` | SP SYS (tras reset) / SP SVC |
| `0x03007FF0` | vector/flag del BIOS |
| `0x03007FF8` | **flag de software IF del BIOS** — lo actualiza el IntrMain del juego; IntrWait/VBlankIntrWait esperan aquí (ver 3.5) |
| `0x03007FFA` | **flag multiboot de SoftReset** (§3.2) |
| `0x03007FFC` | **INTRT** — puntero al IntrMain del juego (IRQ vector) |

### 3.5 IntrWait (0x04) / VBlankIntrWait (0x05)

GBATEK verbatim: IME se fuerza a 1; se espera sobre el **flag BIOS
`[0x03007FF8]`** (16 bits en GBA) con máscara `r1` (r1=0 → cualquiera); `r0=1`
descarta los flags viejos antes de esperar (VBlankIntrWait = IntrWait con
r0=1, r1=1, y limpia los bits esperados al volver. El handler del juego
(IntrMain) es quien OR-a a `[0x03007FF8]` al confirmar IF por W1C — como
ejecutamos el IntrMain real de la ROM (clonado en `0x03003580`), eso ocurre
solo, sin emularlo.

> IF hardware está en **`0x04000202`** con semántica **write-1-to-clear**
> (GBATEK: «IF Interrupt Request Flags / IRQ Acknowledge»; `0x04000206` es
> *Not used* — el runtime lo tenía ahí y el ack de los juegos se perdía).
> Timers: `0x04000100..0x0400010E` (el runtime los tenía en `0x04000000+i*4`,
> que es DISPCNT/BGCNT — los timers nunca arrancaban).

### 3.6 Entrada y retorno de IRQ — el thunk del BIOS, verbatim (2026-10-20)

GBATEK «BIOS Interrupt handling» (rom, literal):

```
00000018  b      128h                ;IRQ vector: jump to actual BIOS handler
00000128  stmfd  r13!,r0-r3,r12,r14  ;save registers to SP_irq
0000012C  mov    r0,4000000h         ;ptr+4 to 03FFFFFC (mirror of 03007FFC)
00000130  add    r14,r15,0h          ;retadr for USER handler $+8=138h
00000134  ldr    r15,[r0,-4h]        ;jump to [03FFFFFC] USER handler
00000138  ldmfd  r13!,r0-r3,r12,r14  ;restore registers from SP_irq
0000013C  subs   r15,r14,4h          ;return from IRQ (PC=LR-4, CPSR=SPSR)
```

Tres contratos que un ejecutor estático no puede saltarse:
1. **Marco de 6 palabras en SP_irq ANTES de llamar a INTRT** (el IntrMain de
   Nintendo se escribe encima y lo espera intacto; sin él, pop-garbage: nunca
   confirma IF ni actualiza [0x03007FF8]).
2. **R14 = 0x00000138 al llamar** — el `BX LR` final del IntrMain vuelve AL
   THUNK, no al juego; el thunk hace `ldmfd + subs pc,r14,#4` con
   R14_irq=pending+4 ( Thumb: subs devuelve la instrucción interrumpida —
   re-ejecución, quir oficial del 7TDMI).
3. **INTRT se llama SIEMPRE en ARM** — `ldr r15,[...]` no propaga bit0 a T
   (GBATEK: «handler is called in ARM state»). El `|1` que los juegos ponen en
   INTRT es un flag de estado para el propio IntrMain, no para el salto.

Emulación adoptada (`gba_check_irq` + centinela de dispatcher 0x138/0x139 →
`gba_irq_exit()`): idéntico al thunk; además la entrada se toma SOLO en frontera
de bloque (flag `gba_irq_due` que consume el bucle del dispatcher; vblank ya cae
en frontera) — así el `pending` es el primer instr del bloque siguiente y su
clave existe por construcción (medido: con entrada a mitad de bloque el retorno
pedía claves interiores inexistentes, UNDEF `0x08000b00` con el game loop sano
en `0x08000afe`). Gránulo: retardo ≤1 bloque por IRQ — más fino que cualquier
cosa que comprueben los juegos (timing de IRQ por frame/VCOUNT).

---

## 4. Autocaída de código a IWRAM (por qué el framebuffer estaba negro)

FireRed se copia a sí mismo rutinas a IWRAM durante el arranque y las ejecuta desde
allí. El BFS del recompilador solo levanta la imagen del ROM, así que esas direcciones
no tenían bloque: `gba_running = 0` y framebuffer negro con **una sola clave indefinida**.

Observado con trazas del runtime (no adivinado):

| Escritor | Destino IWRAM | Fuente ROM | Cómo se copia |
|---|---|---|---|
| bucle de arranque `0x080006a8` | `0x03003544..0x03003574` | tabla en `0x080006ec` | STR word a word |
| `0x080005d4` | `0x03003580` (IntrMain) | `0x08000248` | STR word a word |
| `0x081e3bd4` | `0x030028e0..0x03002b1a` | `0x081dc114` | **SWI 0x0B CpuSet** |

Intentos **fallidos** de descubrir la tabla estáticamente (documentado para no repetirlos):

1. buscar el literal `0x03003580` en el ROM → 1 solo hit;
2. validar entradas de 12 bytes `{src, dst, ctrl}` → 115 falsos positivos, porque el
   `ctrl` coincidía con codificaciones Thumb legítimas;
3. exigir rachas ≥3 de entradas válidas → **0 tablas**. No hay formato reconstruible:
   el par `{0x081e9f98, 0x03003540}` de la tabla es **data** (una tabla de punteros),
   no código, y el tamaño de copia no está en ningún campo legible.

Mecanismo adoptado: `tools/iwram_relocs.json` declara `{rom, iwram, len, thumb}` y
`recompiler.js` **clona** el bloque ya levantado con la clave de IWRAM (delta constante).
Es válido porque esas rutinas son PIC: las ramas son relativas, así que el clon encadena
con sus propios clones. Los literales se leen por PC absoluto, o sea el pool del ROM,
que sigue accesible.

**Dos trampas del clonado**:

* El C emitido contiene **direcciones absolutas de ROM** (`R[15] = 0x8000374u`, destinos
  de rama). Hay que remapear todo *address-instrumento* que caiga dentro de la región
  fuente; si no, los saltos internos del clon apuntan a la ROM y el BIOS/juego para.
* El clonado necesita **presupuesto propio** (20 % de `maxBlocks`): el BFS consume el tope
  entero, así que clonar después del tope no clonaba nada (medido: 0 bloques clonados).

---

## 5. Herramientas de diagnóstico (usarlas antes de razonar sobre el código)

Todas las trazas están bajo `#if defined(GBA_TRACE) && defined(GBA_NO_FILE)`; se activan
con `GBA2APK_TRACE=1` (crea un espacio de caché de objetos aparte).

Formato: `trace: <tag> <valor>`, el byte alto del tag identifica al emisor y los bits
0-23 son dato. **Regla: enmascarar siempre el dato a bits 0-23** (`0x2A000000u | (a & 0x00FFFFFFu)`);
hacer `|a` con `a` grande o `d << 1` **desplaza el prefijo** y el lector interpreta otra cosa.

| Tag | Emisor | Valor |
|---|---|---|
| `bt <clave> <n>` | n-ésimo bloque ejecutado (los primeros 4000) | |
| `0x18......` | vblank: DISPCNT | PC |
| `0x19......` | vblank: DISPSTAT | VCOUNT | IF<<16 |
| `0x2A......` | escritura en IWRAM (zona de código) | PC que escribe |
| `0x2C..<ch><count>` | DMA: canal y cuenta | fuente (offset ROM) |
| `0x2D......` | DMA: fuente (24 bits) | destino completo |
| `0x4F......` | SWI: tras el prólogo | R[15] |
| `0x52......` | SWI: antes de caer al vector | R[15] \| modo<<4 |
| `0x5A00000m` | SoftReset consumado: m=1 destino ROM, m=2 WRAM | R[15] |
| `0x50......` | entrada de excepción (vector) | slot \| LR_excepción |
| `0x51......` | R[15] tras `b->fn()` (primeros bloques) | R[15] |
| `0x4E......` | R[15] en `gba_hw_advance` (primeros bloques) | R[15] |
| `0x55......` | **clave indefinida** | clave del bloque anterior |
| `0x56......` | al fallar: `INTRT>>8` (0x03007FFC) | último SWI invocado |
| `0x54......` | al fallar: IF | IE | modo<<16 |
| `0x0B......` | entrada CpuSet | destino |
| `0x570000nn` | entrada SWI | R0 |

`node tools/tests/iw_parse.js` agrega y traduce todo esto.

### 5.1 Canales del harness (`emit` en `tools/tests/rom_smoke.js`) — formato hex8 fiable

Cada línea es `<tag> PC=<8 hex> T=<8> BLK=<8> UNDEF=<8>`. **Usar SIEMPRE este
canal para volcar memoria**: el volcador byte-a-byte por `SYS_WRITE0` deja una
nibble suelta si la longitud es impar y el lector recorta los datos (bug (49):
durante horas se persiguieron palabras «corruptas» como `0x43002000` que eran
producto del propio volcador).

| Tag | Campos (a, b, c, d) | Para qué |
|---|---|---|
| `tick`/`hw` | PC · modo/CPSR-T · contadores | estado por frame; `hw` = IE\|IF<<16, IME\|DISPCNT<<16, **INTRT**, KEYINPUT\|BIOSIF<<10\|VCOUNT<<26 |
| `cps` + `00`…`0f` | CPSR y R0-R15 al cerrar el frame | decir en qué MODO queda el hilo (IRQ = `0x…d2`) |
| `tr` | clave anterior · clave despachada · índice | la secuencia real de bloques (anillo de 16) |
| `rd` | addr · valor · **clave del bloque lector** | de dónde salen los punteros que se copian a IWRAM |
| `wr` | addr · valor · **clave del bloque autor** | autor de cualquier escritura `<0x04000000` (anillo de 16) |
| `w1` | R15 de ENTRADA · clave · addr · valor | **circulares**: `INTRT` y la tabla de IntrMain (`0x03003500-0x03003700`). El primer escritor no interesa; el último sí |
| `mw` | addr · valor | volcado de memoria huésped (y de ROM) alineado a palabra |

**Regla de oro añadida a golpes (bug (47))**: todo hook de lectura de hardware
debe comprobar el *chip select* antes de decidir, porque `gba_rw` enmascara a 26
bits y las direcciones espejeadas caen dentro de los rangos ingenuos —
`0x03007FFC` (INTRT) es alias de `0x0400010C` (TM2CNT_L). Sin guarda, el hook
devuelve el contador de timer y **el instrumento de diagnóstico miente**.

**Trampa de lectura**: las trazas salen en **orden de semihosting**, que no siempre
coincide con el orden de ejecución entre módulos. Con `sed -n '9,20p'` se ve la
secuencia real; con `grep … | tail` se confunde. También: si el runtime **no compila**,
el log que queda es el de la corrida anterior (por eso `rom_smoke.js` borra
`qemu_live.log` *antes* de compilar, no solo antes de ejecutar).

---

## 6. Costes reales (para no optimizar lo que no manda)

Medido sobre el ROM real a `-O2`, modo eco (2 jobs):

| Concepto | Valor |
|---|---|
| C generado | 215 MB, 50 unidades, ~1,49 M de instrucciones |
| clang `-O2` mono-hilo | **≈0,72 MB/s** (1,35 s por MB) |
| pasada completa de unidades (fresco, 2 jobs) | 23–28 min |
| extrapolado a 6 jobs | ≈9 min |
| **QEMU** | **3,2 s** — nunca fue el cuello de botella |
| iteración con todo cacheado | 10–12 s |

Reglas que de aquí se siguen:

* **No tocar el template de `recompiler.js` al depurar.** Cambiar `master.c` (declara los
  100 000 `extern gbb_N`) invalida el cuerpo entero. Cambiar `gba_runtime.c` cuesta ~1,4 s.
* Unidades y runtime se compilan en **espacios de flags distintos** (aunque las flags
  sean iguales) para que tocar el runtime no recompile 215 MB.
* `boot_test` y `rom_smoke` usan directorios de unidades **separados**
  (`units` / `units_synth`): compartirlos borraba la caché de la otra prueba
  (medido: 7 m 47 s en vez de 30 s).
* El umbral "STUCK por bloques" era **falso**: un frame son 280 896 ciclos ≈ 234 000
  bloques, así que cualquier tope menor marcaba así un frame sano. Eliminado.
* La **pila** (`0x03007Fxx`) es lo primero que se escribe en IWRAM y saturaba la cuota
  de trazas: filtrar a la zona de código `< 0x03007D00`.
* El sello `units_stamp.json` debe incluir **el código del generador**
  (`recompiler.js`, `arm.js`) y los ficheros declarativos (`iwram_relocs.json`,
  `exec_seeds.json`). Sin eso, editar lógica de generación o semillas dejaba el sello
  "al día" y la prueba releía unidades viejas.
* Declarar direcciones en **hex string**, no en decimal: escribir `0x03003580` a mano
  como `50349440` produce `0x03004580` y nada lo avisa.

---

## 7. Andamiaje de pruebas: qué es sintético y qué es real

`tools/tests/synth.gba` (1 KB) es un ROM inventado para probar el dispatcher. Sus
"claves" no tienen significado de hardware real: por ejemplo un `bl` que pone
`LR = target|1` genera la clave impar `0x0800022b` aunque `0x0800022a` sea la dirección
de la siguiente instrucción. **No** usarlo para juzgar semántica de BIOS ni de IWRAM.

Para hechos de hardware: GBATEK/nocash y las trazas del ROM real.
