# AGENTS.md — Instrucciones del proyecto GBA2APK

Este archivo define **cómo trabajar** en este repositorio. Todo agente/contribuidor debe seguirlo.

---

## 1. Objetivo del proyecto

Convertir un ROM Game Boy Advance (GBA) en un **APK Android jugable de máximo rendimiento**, usando **ingeniería inversa + recompilación estática** (cross-compilation), **NO emulación de CPU**.

- **Entrada:** un ROM `.gba` (binario ARM7TDMI).
- **Salida:** un `.apk` instalable que ejecuta el juego **nativo en ARM64**.
- **Prohibido:** empaquetar un emulador genérico. El código del juego debe **recompilarse** a código máquina ARM64.

### Fuentes de referencia
- Recompiladores estáticos / lifters ARM (ej. `recomp`, `gbarecomp`).
- Documentación de hardware GBA (GBATEK, nocash).
- Proyectos de decompilación (ej. `pret/pokefirered`) — solo como referencia de semántica.

---

## 2. Arquitectura

```
ROM (.gba)
  │
  ▼
tools/recompiler.js          # lee ROM byte a byte, desensambla ARM/Thumb, transpila → C
  │
  ▼
cpp/generated/units/uXXX.c   # C generado (código del juego, unidades de 2048 bloques)
                             # + units/master.c: tabla de bloques + dispatcher
cpp/gba_runtime.c            # hardware: memoria mapeada GBA, PPU, APU, DMA, timers, save
  │
  ▼
clang (NDK, cross a aarch64) # cross-compile → libgba2apk.so (AArchip64 nativo)
  │
  ▼
aapt2 + d8 + apksigner       # APK (estilo apkc, sin Gradle)
  │
  ▼
build/app-final.apk
```

**Regla de arquitectura:** la CPU **no** se emula. Solo se reimplementa la **capa de hardware** (memoria mapeada, PPU/APU/DMA/timers/save), que es inevitable e inevitablemente distinta de la CPU.

---

## 3. Convenciones

### Estructura de directorios
```
GBA2APK/
├── AGENTS.md            # este archivo
├── PROGRESS.md          # estado y checklist vivo
├── PLAN.md              # plan por fases (histórico)
├── README.md            # visión general
├── docs/                # ROM_ANALYSIS.md, LEGAL.md
├── tools/               # recompiler.js, rom_header.js
├── android/             # proyecto Android (build.bat estilo apkc)
│   ├── cpp/             # runtime, JNI, código generado
│   ├── assets/rom.gba   # ROM embebida
│   └── build.bat        # pipeline de 7 pasos
└── roms/                # ROMs (GITIGNORED)
```

### Lenguajes y estilo
- **recompiler.js / rom_header.js**: Node.js ES6 CommonJS, `const`, sin dependencias externas.
- **gba_runtime.* / gba2apk.c**: C99 estándar, 4 espacios de indentación, sin extensiones no portables (evitar VLA, compiler intrinsics salvo `<stdint.h>`/`<string.h>`).
- **MainActivity.java**: Java clásico (no Kotlin) — el build no usa Gradle ni Kotlinc.
- Comentarios en **español** (coherente con el resto).

### Comentarios
- Documentar la **semántica GBA** de cada registro/instrucción al implementarla (ej. `/* DISPCNT 0x04000000 */`).
- Marcar con `TODO:` lo que falta. Nunca dejar código "falso" que parezca funcional.

---

## 4. Pipeline de build

### Comandos
```bat
cd android
build.bat
```
Salida: `android\build\app-final.apk`

### Variables de entorno requeridas
```
JAVA_HOME    = C:\Users\leoni\tools\jdk-17
ANDROID_HOME = C:\Users\leoni\Android\Sdk
NDK_HOME     = C:\Users\leoni\Android\Sdk\ndk\26.1.10909125
```
`PATH` debe incluir: `JAVA_HOME\bin`, `ANDROID_HOME\platform-tools`, `build-tools\34.0.0`, `cmdline-tools\latest\bin`, `NDK_HOME`.

### Pasos del pipeline (build.bat)
0. `recompiler.js` → genera `tools/generated/units/uXXX.c` + `units/master.c`
  (bloques en unidades de 2048; el orden es determinista: subir el tope de bloques
  solo añade unidades nuevas — las existentes no cambian → la caché de objetos vale)
  **Se auto-omite** si el ROM y el tope de bloques no cambian (sello en
  `tools/generated/units_stamp.json`, que además poda los `.c` obsoletos). Para
  forzar la regeneración: borrar ese sello. Ojo: alternar `boot_test` (synth.gba)
  y `rom_smoke` (ROM real) invalida el sello en cada cambio, porque ambos escriben
  en el MISMO directorio de unidades.
1. `compile_units.ps1` → compila cada `.c` a `build\obj\*.o` con clang
   (`--target=aarch64-linux-android24 -O2`), **paralelo + caché MD5**; enlaza
   `@build\objs.txt` (rutas con `/` — en los response files los backslashes se escapan)
   → `libgba2apk.so` (AArchip64 nativo)
2. `aapt2 compile` recursos
3. `aapt2 link` + manifest + assets + R.java
4. `javac` → `.class`
5. `d8` → `classes.dex` (usar `dir /s /b` + `@argfile` para listar clases)
6. `jar uf` empaqueta dex + native libs
7. `zipalign` **antes** de `apksigner sign` (alineas después → destruyes la firma
   v2 → `INSTALL_PARSE_FAILED_NO_CERTIFICATES`) + `apksigner verify`

### Notas críticas del build
- **El harness QEMU arranca en EL1 con el MMU apagado y el FPU deshabilitado.**
  Con `-O1` o superior clang emite accesos de 64 bits desalineados y instrucciones
  NEON: ambas cosas **abortan** en ese entorno (alignment fault / FP trapped), el
  huésped cae en la tabla de vectores (`PC=0x200`) y se queda quemando un núcleo.
  Por eso las pruebas usan `-mstrict-align` y habilitan FP en `_start`
  (`mov x0,#0x300000; msr cpacr_el1,x0; isb`). Ver `PROGRESS.md` §BUG RESUELTO #1.
- Las pruebas corren a **`-O2`, el mismo nivel que el APK**, para validar exactamente
  lo que corre en dispositivo (`GBA2APK_TEST_O` para cambiarlo).
- **`RECOMP_BLOCKS`** (env o build.bat, default 100000) limita los bloques recompilados.
- El manifest debe declarar `<uses-sdk minSdkVersion="24" targetSdkVersion="34"/>`:
  Android 15+ rechaza instalar sin targetSdk ≥ 24 (`INSTALL_FAILED_DEPRECATED_SDK_VERSION`).
- **No enlazar libm**: `gba_runtime.c` trae `sin/cos/atan/round` propias (si no,
  el `.so` queda con símbolos sin resolver).
- **`call`** es obligatorio al invocar `.bat` desde `.bat` (d8, apksigner) si no, el control no regresa.
- **No usar Android Studio ni Gradle.**
- **JNI headers**: usar los del NDK (`sysroot/usr/include/jni.h`), **no** los del JDK (faltan `stdio.h` si se mezclan).
- **ndk-build/cmake** pueden fallar por Python embebido; usar `clang` directo (ya está así).

---

## 5. Testing

### Referencia obligatoria antes de tocar semantics
`docs/BIOS_CONVENCIONES.md` — numeración real de los SWI del BIOS, convención de
retorno, SoftReset (00h) y RegisterRamReset (01h), flag multiboot 0x03007FFA,
autocaída de código a IWRAM, tabla de trazas del harness y
costes medidos. Está ahí porque estos datos se descubrieron a base de fallos y
**no son intuitivos desde el código** — están anotados con su evidencia. Si un ROM se comporta raro sin errores,
mirar allí primero.

### Dónde está el ROM de pruebas
En la **raíz del repo** (`roms/` está vacío): `Pokemon - FireRed Version (USA,
Europe) (Rev 1).gba`. `rom_smoke.js` lo toma de ahí por defecto; pasarle una ruta
equivocada falla con ENOENT pero deja el `tools/tests/smoke_out/rom.bin` de la
corrida anterior. Volcar direcciones del ROM con Node usa **siempre ese fichero**,
en hexadecimal y con `0x` (ver `PROGRESS.md` bugs (51)-(54)).

### Nivel 1 — Compilación (obligatorio en cada cambio)
```bat
cd android && build.bat
```
Debe terminar con `[build] LISTO: build\app-final.apk` y exit 0.

### Nivel 2 — Verificación del artefacto
```powershell
llvm-readelf -h android\libs\arm64-v8a\libgba2apk.so   # debe decir AArch64
aapt2 dump badging android\build\app-final.apk          # package com.gba2apk
```

### Nivel 3 — Pruebas unitarias del recompilador
- `tools/recompiler.js` debe poder procesar la ROM y generar C sin errores.
- Verificar que el C generado **compile** (el pipeline lo hace).
- Comparar desensamblado de secciones conocidas contra una referencia (GBATEK/`recomp`).

### Nivel 4 — Prueba en dispositivo
```bat
adb install build\app-final.apk
adb shell am start -n com.gba2apk/.MainActivity
```
Requiere dispositivo/emulador Android. Sin dispositivo, documentar que es pendiente.

### Modo eco (no freír el equipo mientras se itera)
```bat
set GBA2APK_ECO=1 && node tools\tests\boot_test.js
```
`tools/eco.js` baja prioridad y afinidad del proceso de prueba (los hijos
heredan: powershell → clang → qemu), reduce los jobs de clang y añade
`-accel tcg,thread=single` a QEMU. **No cambia la semántica**: los ciclos GBA
los aporta el dispatcher (`gba_hw_advance`), no el reloj del host. Variables:
`GBA2APK_ECO`, `GBA2APK_JOBS`, `GBA2APK_ECO_CORES`, `GBA2APK_ECO_PRIORITY`,
`GBA2APK_ECO_SHIFT`, `GBA2APK_TRACE=1` (trazas del dispatcher),
`GBA2APK_TEST_O` (nivel -O de las unidades). `compile_units.ps1` acepta
`GBA2APK_ECO`/`GBA2APK_JOBS` sin node.

### Regla de pruebas exhaustivas
Cada instrucción traducida en `recompiler.js` debe tener:
1. Caso de prueba: entrada (bytes del ROM) → salida C esperada.
2. Verificación de que compila.
3. (Cuando haya dispositivo) verificación de comportamiento.

### Disciplina de diagnóstico (obligatoria al depurar el arranque)
Cada pasada de prueba cuesta ~30 s de dos núcleos al 100 % (y el equipo se calienta).
Para no convertir la observación en adivinanza:

1. **Una pasada = una pregunta**, escrita antes de lanzar.
2. **Validar el instrumento antes de creer su salida**: volcar una constante que
   ya se conozca por otra vía. Dos sesiones perdidas sobre lecturas falsas
   (hook de timers sin guarda de región; volcador de memoria sin terminador de
   línea) — ver `docs/SESION_2026-10-20.md` §2.
3. **Matar la hipótesis leyendo**: `smoke_out/rom.bin` con Node, el C generado,
   o el fuente del helper. No todo se resuelve ejecutando.
4. **Una variable por pasada** (runtime o generador, no ambos).
5. **Dos pasadas por hipótesis**: sin evidencia nueva tras dos, se abandona y se
   documenta como abandonada.
6. **No afirmar en comentarios/docs** valores no reconfirmados con un canal
   validado — se propagan como premisa a la sesión siguiente.
7. **Trazas cortas**: la cuota de trazas alta multiplica el coste de QEMU por
   semihosting (medido: 26 s → 2 m con la misma corrida).

---

## 6. Flujo de trabajo

1. **Leer el bloque «PUNTO DE ENTRADA» de `PROGRESS.md`** — estado verificado, el único
   bloqueador, comandos y deudas. Es el arranque de una sesión nueva.
1b. **Leer el último `docs/SESION_*.md`** — método usado, trampas del entorno,
   hechos ya confirmados del ROM (no volver a deducirlos) y el siguiente paso
   concreto. Al cerrar una sesión con cambios sustanciales se escribe uno nuevo.
2. **Leer `PROGRESS.md`** — saber qué está hecho, qué sigue.
3. **Elegir una tarea** pendiente (ver `PROGRESS.md` §Tareas).
4. **Implementar** siguiendo las convenciones.
5. **Probar** (Nivel 1 + 2 obligatorios; Nivel 3 según aplique).
6. **Actualizar `PROGRESS.md`** — marcar completado, añadir nota.

### Reglas al actualizar PROGRESS.md
- Nunca marcar algo como ✅ sin prueba de compilación.
- Añadir fecha y nota breve de lo hecho.
- Mantener la sección "Tareas pendientes" como fuente de verdad.

---

## 7. Legalidad

- ROMs de usuarios propios (`roms/` y `assets/` **gitignored**).
- APK solo para **uso personal** — no distribuir (contiene assets con copyright de Nintendo/Game Freak).
- Ver `docs/LEGAL.md`. Ingeniería inversa para interoperabilidad amparada (Directiva UE 2009/24/CE).

---

## 8. Decisiones técnicas ya tomadas (no revertir)

| Decisión | Motivo |
|---|---|
| Sin Gradle/Android Studio | El usuario pidió build minimalista estilo `apkc`. |
| Recompilación estática, no intérprete | El usuario descartó emulación. |
| C, no Kotlin | Evitar Kotlinc en el pipeline manual. |
| `clang` directo, no ndk-build/cmake | ndk-build falla por Python embebido del NDK. |
| Comentarios en español | Coherencia del proyecto. |
