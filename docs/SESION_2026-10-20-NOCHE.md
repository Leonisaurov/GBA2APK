# SESIÓN 2026-10-20 (noche) — el muro del arranque, explicado

Cierra el hueco que dejó `docs/SESION_2026-10-20.md` §6. **No repite el estado**
(vive en `PROGRESS.md` § PUNTO DE ENTRADA): registra método, hechos confirmados
y el siguiente paso concreto.

Lectura previa obligatoria: `AGENTS.md` → `PROGRESS.md` § PUNTO DE ENTRADA →
`docs/SESION_2026-10-20.md` → `docs/BIOS_CONVENCIONES.md`.

---

## 1. Pregunta única de la sesión

*¿Qué bloque escribe `0x06110000` en `0x03003550` y con qué instrucción construye
ese valor?* — la que quedó anotada al cierre de la sesión de tarde.

**Respondida**, y la respuesta derriba el planteamiento: `0x03003550` no es el
escenario del problema. Escriben **EWRAM**, y `0x06110000` no lo construye nadie:
es `[base+0x10]` con **base = 0/1**, o sea una lectura de puntero sobre una tabla
del juego que **nunca se inicializó**.

---

## 2. Hechos confirmados (con canal de evidencia)

Canales usados: `rom.bin` leído con Node, desensamblado de referencia con
`llvm-objdump` (armv4t / thumbv1) sobre ELFs sintéticos, y las trazas `bt`/`wr`/
`w1`/`bz`/`w2`/`mw`/`sz` del harness. Todos los números de esta sección son
reproducibles con los comandos de §5.

1. **El blob en `0x08000248` (INTRT) es el IntrMain del juego**, ARM, autocontenido,
   y se lo clona en IWRAM: la tabla del loader (`0x080006ec` = `(0x08000248 →
   0x03003580)`) lo copia 13 palabras, y `0x08000700` = `0x03007FFC` es el pool de
   la escritura `INTRT := 0x03003580`. Su pool termina en `0x0800039c`/`0x080003a0`.
2. **Camina 15 entradas indexadas por bit de tipo** (`ands r0,r1,#4/#0x80/#0x40/…`
   en stride 4), con r1 = `[base+0] | [base+0]>>16` y bandera en `[base+8]`
   (halfword: poner 0 = empezar, poner 1 = encontrado). El callback es
   **`[[base + 0x10] + r12]`** y se despacha con `BX R0` en `0x08000370`, tras
   `msr CPSR_c` con **SYS+I+D** (0x1F<<…|0xC0 → `e383301f`).
3. **`base = [0x03007438]`** (pool `0x0800039c`, doble indirección:
   `ldr r1,[pc,#0x6c]; ldr r1,[r1]; ldr r0,[r1,r12]; bx r0`).
   **La palabra `0x03007438` no aparece en ningún literal del ROM** (buscado
   byte a byte, sin alinear, 0 hits). La pone `InterruptInit()` en código del
   juego **después** de habilitar IRQ.
4. **Medido con el anillo `bz` (nuevo): en nuestra corrida `[0x03007438] == 1`**, y
   el 1 lo escribió el propio blob (`strh #1,[r3,#8]` con base 0/1). Por eso el
   callback sale de leer en la zona baja (espejo BIOS/ROM) → `0x06110000`, y el
   dispatcher pide la clave `0x06110001|T` → `UNDEF=0x3FF` cada vblank.
   `0x06110004 = 0x06110000+4` es la propagación del retorno, tal como se sospechaba.
5. **El hilo principal sí progresa**: `bt` muestra `0x08000204 → 0x080003a5 →`
   RegisterRamReset (`0x081e3bf1`) → `0x0800097d/0x08000997` → IME=0x7FFF
   (`0x080005d4` escribe `0x0300352c`) → loader (`0x0800069d/0x080006a9`) →
   `0x080003cf` → lazos de threads en `0x081dc881/887/88d/89b/8ad` (CpuFastSet),
   `0x081dd6xx`, `0x081e410x`. 68 claves únicas ejecutadas. Es decir: **no es un
   bucle de re-arranque**, es el lazo de调度 de threads que no puede progresar
   porque el IntrMain que se lleva los vblanks está despachando a tierra.
6. **Dato de instrumentación importante**: el anillo `wr` tiene filtro
   `a < 0x04000000`, así que **las escrituras a EWRAM (`0x02xxxxxx`) no se
   veían** — de ahí la sensación de que `0x06110000` "no lo escribía nadie".
   Ahora se ven en el log nuevo (autores `0x03003580` y `0x08000320`).
7. **La clave indefinida real es `0x030035FF`** (trace `hw`: `PC=06110001
   T=00800001 BLK=03003580 UNDEF=000003ff`, y `CPSR&0x1F = 0x1F` = modo SYS con
   **T=1**). Es el clon IWRAM ejecutándose en Thumb *dentro* del bloque ARM
   96 bytes `0x03003580`: se come su propio pool (`[0x03003654] = 0x20000072`),
   `movs`/`lsl` ponen `0x06110000` en R0 y el `bx r0` de los escombros salta a
   VRAM. **La causa raíz del muro es la T del clon**, no el valor `0x06110000`.
   (La tarde se diagnosticó `BLK=0x03003580`, pero leyéndolo como dato, no como
   clave `addr|T`.)

## 3. Lo que se cambió (sin cerrar todavía)

- **Instrumentación nueva, cara barata (no invalida unidades):**
  - canal `bz` (16): lecturas/escrituras de `0x03007438/0x0300743c`, del espejo
    BIOS `<0x100` y de la zona de registros del blob, con **R12 y CPSR** del
    momento. `gba_runtime.c::gba_bz_ring`.
  - canal `w2` (16, permanente): quién escribe `0x03007438`, el área
    `0x020000d0-0x020000f0`, y cualquier escritura cuyo valor sea un candidato de
    base (`0x02000200`, `0x020000d4`, `0x020001e8`).
  - `rd` ahora también captura EWRAM `0x02000000-0x02000300`.
  - `mw`: la ventana de volcado estaba **fijada en 5 rangos** (`for r<5`) y
    silenciosamente tiraba los rangos nuevos; ahora usa `sizeof/sizeof`.
    Rangos nuevos: `0x02000000+0x60`, `0x02024800+0x40`, `0x03007420+0x20`,
    `0x020000c0+0x40`, `0x03003640+0x40`.
  - `sz`: **auto-validación del canal** (regla §3.2 de la sesión de tarde) —
    refiere `0x03007438` y `0xe3a03301` por la misma vía que se está usando.
    Pasó: `sz PC=03007438 T=03007438 BLK=e3a03301 UNDEF=e3a03301`.
- **Herramienta nueva**: `tools/mkelf.js` — envuelve un blob plano
  en un ELF32-ARM mínimo para desensamblarlo con el `llvm-objdump` del NDK.
  Costó 5 iteraciones: `e_shentsize`=40, `e_shoff`=52 **antes** de `.shstrtab`,
  e_flags solapando con e_shstrndx, y `Buffer.write` de la shstrtab con UTF-8
  (usar `Buffer.from(s,'binary')`). Ya en `tools/mkelf.js`.
- **Intento de fix (NO activo todavía)**: `gba_intr_dispatch_guard(key)` en
  `gba_runtime.c`, llamado desde el dispatcher (`tools/recompiler.js` → master.c)
  antes de dar el bloque por indefinido. Rechaza despachar un callback que no
  caiga en rango con código (EWRAM/IWRAM/ROM/espejo BIOS) y devuelve por
  SPSR_irq → centinela 0x139 (`gba_irq_exit`). **Tres versiones, ninguna disparó**:
  1) exigía `pc == 0x08000370` (el BX del clon está *dentro* del bloque, la clave
  es la de entrada); 2) exigía modo IRQ (el blob pasa a SYS+I+D antes del BX);
  3) exigía `!(CPSR & CPSR_T)` — y ahora **T=1** (hecho 7), que es justo el bug
  sin arreglar. La guarda es una muleta: el fix real es §4.1. Decidir si se
  queda (útil como red de seguridad) o se retira.

## 4. Siguiente paso concreto (por orden, barato primero)

1. **Arreglar el estado Thumb del clon.** La clave despachada es `0x030035FF`,
   modo SYS, T=1, dentro de un bloque que es ARM por construcción
   (`iwram_relocs.json: thumb:false`, tabla `{0x3003580, gbb_100000, 96}`).
   Preguntas a responder leyendo primero:
   - ¿quién pone T=1? Candidatos: (a) el `bl 0x08000708` de un clon con
     direccionamiento mal remapeado, (b) la siembra de `bx r0` del bloque
     `0x08000320`, que propaga el bit 0 de R0 = `0x06110000|…`, (c) el retorno
     del thunk BIOS.
   - Canales: `tr` (transiciones PC→PC), `cps` (CPSR al cerrar frame), y el
     `bz` nuevo con CPSR por lectura. Filtrar `hw`/`cps` para ver `CPSR&0x1F`.
   - Prueba barata: `iw_parse.js` sobre `qemu_live.log` + `grep -a 'tr '` para
     la transición que entra a `0x030035FF`.
2. **`0x03007438` (base del IntrMain) nunca se inicializa en nuestra corrida.**
   No es un bug *per se*: el ROM lo hace más tarde. Pero si el clon se ejecuta
   en Thumb y corrompe su propio pool (`0x03003640-0x0300367c` está lleno de
   registros con stride 0x20 y el pool base debería estar en `0x03003654`), hay
   que comprobar que **el clon no escribe dentro de sí mismo**: comparar
   `mw 0x03003640..` con `mw 0x08000740..` (el ROM original) — si difieren, el
   remapeo de direcciones del clon (`delta`) está fallando, y eso es bug del
   lifter, no del juego.
3. **Nivel 1 y 2 siguen pendientes** (`cd android && build.bat` +
   `llvm-readelf`/`aapt2`). Ojo: se tocó `gba_runtime.h` (declaración de
   `gba_intr_dispatch_guard`) y **ccache.js no hashea cabeceras** (deuda 3 de
   PROGRESS) → para el build del APK limpiar `tools/tests/cache` y `tools/tests/obj`,
   o tocar el `.c` que la incluye.
4. La pasada de 100 000 bloques a `-O2` para confirmar: **no correrla sin avisar**
   (calor, horas).

## 5. Comandos usados (reproducibles)

```bat
:: pasada térmica con los canales nuevos (ROM en la raíz del repo)
set GBA2APK_ECO=1&& set GBA2APK_JOBS=1&& set GBA2APK_ECO_PRIORITY=idle&& set GBA2APK_TEST_O=O0&& set GBA2APK_TRACE=1&& set SMOKE_BLOCKS=100000&& node tools/tests/rom_smoke.js "Pokemon - FireRed Version (USA, Europe) (Rev 1).gba" 6

:: leer canales
grep -a 'bz \|w2 \|sz ' tools/tests/smoke_out/qemu_live.log | grep -av 'PC=00000000 T=00000000' | sort -u
grep -a 'wr PC=02' tools/tests/smoke_out/qemu_live.log | awk '{print $2,$3,$4}' | sort -u
grep -a 'mw PC=030036\|mw PC=030074' tools/tests/smoke_out/qemu_live.log | sort -u

:: desensamblar cualquier trozo del ROM (referencia llvm, no nuestro decodificador)
node -e "const f=require('fs'),b=f.readFileSync('tools/tests/smoke_out/rom.bin');f.writeFileSync('tools/tests/smoke_out/x.bin',b.subarray(0x248,0x350))"
node tools/mkelf.js tools/tests/smoke_out/x.bin tools/tests/smoke_out/x.elf 0x08000248
%C:/Users/leoni/Android/Sdk/ndk/26.1.10909125/toolchains/llvm/prebuilt/windows-x86_64/bin/llvm-objdump.exe% -d tools/tests/smoke_out/x.elf
```

Formato de los canales nuevos: `bz DIR VAL CLAVE R12` (+`bzc CPSR`),
`w2 DIR VAL CLAVE PC_ENTRADA`, `sz REF ACTUAL REF ACTUAL`.

## 6. Autocrítica operativa de esta tanda

- **Tres pasadas gastadas en una guarda que no disparaba** porque insistí en
  interceptar *en el despacho* cuando el síntoma ya gritaba la causa (`T=1` en
  `hw`, que llevaba todo el día delante). Regla §3.1 violada: la pregunta de la
  pasada 3 y 4 no era la pregunta que faltaba hacer.
- El `for (r<5)` del volcador es la trampa de instrumento nº 4 de la serie
  (`(47)`, `(49)`, `(50)`): **el instrumento no avisa de que recorta**. Validado
  por azar con `sz`; sin esa validación habría vuelto a leerse el vacío como
  hecho.
- `wr`/`w1` filtraban por rango y **eso no estaba en ningún sitio visible**: la
  mitad de la sesión se fue creyendo que nadie escribía EWRAM. Dejar los filtros
  de los anillos documentados junto al anillo (hecho en el comentario de `bz`).
