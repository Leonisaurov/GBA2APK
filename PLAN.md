# Plan: GBA2APK — Conversor de ROM Game Boy Advance a APK Android (sin emulador)

> **Proyecto:** `C:\Users\leoni\Desktop\Develop\GBA2APK`
> **ROM de trabajo:** `Pokemon - FireRed Version (USA, Europe) (Rev 1).gba` (16 MiB, SHA256 `729041B940AFE031302D630FDBE57C0C145F3F7B6D9B8ECA5E98678D0CA4D059`)
> **Objetivo:** Producir un APK Android jugable a partir de un ROM GBA, con **máximo rendimiento**, **sin emulador** (transpilación/recompilación estática del código del juego a código nativo Android), usando un cartucho propio del usuario.

---

## 0. Aclaración de viabilidad (leer antes de empezar)

Un ROM GBA es un **binario compilado para ARM7TDMI** (instrucciones ARM/Thumb) más assets comprimidos. No contiene código fuente. Por tanto:

- **No existe un "conversor genérico"** que tome *cualquier* ROM GBA y produzca un APK nativo con máximo rendimiento. Eso equivaldría a escribir un recompilador estático ARM→ARM64/x86 + un reimplementador de todo el hardware GBA, un proyecto de años.
- Lo que sí es viable y coincide con tu petición ("no emulador, máximo rendimiento") es la **recompilación estática por juego**: desensamblar/reutilizar una decompilación existente del juego y compilarla a código nativo para Android, reimplementando solo la capa de hardware (PPU/APU/DMA/save) como librería nativa.
- Para **Pokémon FireRed** existe justamente el proyecto de decompilación bit-exact `pokefirered` (C). Ese es el camino realista y de alto rendimiento.

**Decisión de alcance recomendada:** empezar con Pokémon FireRed (el ROM que tienes). El soporte genérico a otros juegos queda como Fase 6 (investigación), no como entregable inicial.

---

## 1. Aspectos legales (importante)

- El usuario afirma poseer el cartucho original. La ingeniería inversa para **interoperabilidad** está permitida en la UE (Directiva 2009/24/CE, art. 6) y tiene excepciones en el DMCA (EE.UU.) bajo condiciones.
- **PERO:** el APK resultante **no debe distribuirse públicamente**. Contendría assets protegidos por copyright de Nintendo/Game Freak (sprites, música, mapas, texto). Aunque el código sea decompilado/recompilado, los assets siguen protegidos.
- El APK es para **uso personal** del propietario del cartucho.
- El código de `pokefirered` es de ingeniería inversa con fines educativos; revisar su licencia antes de redistribuir código derivado.

> Advertencia: este plan es técnico, no asesoría legal. Si se pretende distribuir, consultar a un abogado.

---

## 2. Arquitectura objetivo

```
┌─────────────────────────────────────────────────────┐
│  APK Android                                        │
│  ┌───────────────────────────────────────────────┐  │
│  │ Kotlin/Java Activity (UI, lifecycle, input)    │  │
│  │  - Controles táctiles (D-pad, A/B/L/R/Start)  │  │
│  │  - Configuración (escala, audio, guardado)     │  │
│  └──────────────┬────────────────────────────────┘  │
│                 │ JNI                                │
│  ┌──────────────▼────────────────────────────────┐  │
│  │ Librería nativa (C/C++, compilada con NDK)     │  │
│  │  - Código del juego (decompilado pokefirered) │  │
│  │  - HAL de plataforma GBA:                     │  │
│  │      · PPU (render → framebuffer 240x160)     │  │
│  │      · APU (mixer → buffer de audio)          │  │
│  │      · DMA, timers, interrupciones            │  │
│  │      · Input (estado de botones)              │  │
│  │      · Save (flash/EEPROM → archivo Android)   │  │
│  │  - Render: OpenGL ES 3 (upscale + shaders)    │  │
│  │  - Audio: AAudio / OpenSL ES                  │  │
│  └───────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────┘
```

**Principio de rendimiento:** código del juego compilado a ARM64 con `-O3`/LTO/NEON; PPU acelerada con SIMD; sin capa de emulación de CPU (el código del juego corre nativo).

---

## 2.5 Build minimalista (estilo `apkc`)

Referencia: https://github.com/ajinasokan/apkc — build system bare-bones que compila APK con comandos secuenciales, sin Gradle/Android Studio.

Pipeline (Windows `.bat`), con variables de entorno `JAVA_HOME`, `ANDROID_HOME`, `NDK_HOME`:

1. **Compilar código nativo (NDK):**
   ```
   %NDK_HOME%\ndk-build.cmd NDK_PROJECT_PATH=. APP_BUILD_SCRIPT=jni/Android.mk
   ```
   o con CMake:
   ```
   cmake -S cpp -B build -DCMAKE_TOOLCHAIN_FILE=%NDK_HOME%\build\cmake\android.toolchain.cmake -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-24
   cmake --build build
   ```
   → produce `lib/arm64-v8a/libgba2apk.so`.

2. **Compilar recursos:**
   ```
   %ANDROID_HOME%\build-tools\<ver>\aapt2 compile --dir res -o build\res.zip
   %ANDROID_HOME%\build-tools\<ver>\aapt2 link -o build\app.apk -I %ANDROID_HOME%\platforms\android-34\android.jar --manifest AndroidManifest.xml build\res.zip
   ```

3. **Compilar Java/Kotlin:**
   ```
   javac -d build\classes -cp %ANDROID_HOME%\platforms\android-34\android.jar src\*.java
   ```

4. **Dex:**
   ```
   %ANDROID_HOME%\build-tools\<ver>\d8 --output build build\classes\*.class
   ```

5. **Empaquetar dex + native libs en el APK:**
   ```
   cd build && jar uf app.apk classes.dex && cd ..
   (copiar lib/ a build/lib/ y añadir con aapt add, o usar aapt2 con --java)
   ```

6. **Firmar:**
   ```
   %ANDROID_HOME%\build-tools\<ver>\apksigner sign --ks keystore.jks --out build\app-signed.apk build\app.apk
   ```
   (o `jarsigner` para debug).

7. **Zipalign:**
   ```
   %ANDROID_HOME%\build-tools\<ver>\zipalign -p 4 build\app-signed.apk build\app-final.apk
   ```

**Entregable:** `build\app-final.apk` instalable.

El script completo se guarda en `android/build.bat` y se ejecuta con un solo comando: `android\build.bat`.

---

## 3. Fases del proyecto

### Fase 0 — Preparación del entorno (requiere permiso para instalar)
Enfoque **minimalista estilo `apkc`** (sin Android Studio ni Gradle): solo command-line tools.

Herramientas necesarias:
- **JDK 17** (javac, jarsigner) — variable `JAVA_HOME`
- **Android SDK command line tools** (sdkmanager) — variable `ANDROID_HOME`
  - build-tools (aapt2, d8, zipalign, apksigner)
  - platforms;android-34 (android.jar)
- **NDK r26+** (clang, cmake) — variable `NDK_HOME`
- **Git** — ya instalado en `C:\Program Files\Git\cmd\git.exe` (no esta en PATH; usar ruta completa o añadir al PATH)
- **Node.js** (ya instalado) para scripts de analisis del ROM

> ⚠️ **Pedir permiso explícito antes de instalar cada una** (política del usuario).
> No se instala Android Studio ni Gradle: el build se hace con comandos secuenciales (ver seccion "Build minimalista estilo apkc").

Tareas:
- [ ] Verificar ROM: tamaño 16 MiB, header GBA válido.
- [ ] Calcular y registrar checksums (SHA256 ya obtenido).
- [ ] Crear `.gitignore` (ignorar ROMs, builds, `.gradle`).

**Entregable:** entorno listo + `docs/ROM_ANALYSIS.md`.

---

### Fase 1 — Análisis del ROM
Objetivo: entender el ROM y validar que es FireRed Rev 1.

Tareas:
- [ ] Parsear header GBA (offset 0xA0: título "POKEMON FIRE", ID "BPRE", maker "01", etc.).
- [ ] Verificar checksum del header (byte 0xBD).
- [ ] Identificar regiones de código y assets.
- [ ] Documentar en `docs/ROM_ANALYSIS.md`.

Herramientas: script Node.js propio (`tools/rom_header.js`, sin instalar nada extra).

**Entregable:** `tools/rom_header.py` + `docs/ROM_ANALYSIS.md`.

---

### Fase 2 — Obtención y validación de la decompilación
Objetivo: obtener `pokefirered` y verificar que reproduce el ROM bit-exact.

Tareas:
- [ ] Clonar `https://github.com/pret/pokefirered` (requiere git + permiso; git no esta instalado actualmente).
- [ ] Colocar el ROM en la ruta esperada por el proyecto.
- [ ] Compilar con `make` → debe generar un ROM idéntico al original (comparar hashes).
- [ ] Si el hash coincide, la decompilación es válida y podemos confiar en ella.

**Entregable:** `roms/` con el ROM (gitignored) + build verificado.

> Nota: esto valida que tenemos el código fuente real del juego, no una aproximación.

---

### Fase 3 — Port del código a Android (NDK, build minimalista)
Objetivo: compilar el código del juego como librería nativa Android y empaquetar APK con el pipeline apkc.

Tareas:
- [ ] Crear estructura `android/` estilo apkc: `AndroidManifest.xml`, `res/`, `src/`, `jni/` (o `cpp/`), `assets/`, `build.bat`.
- [ ] Compilar nativo con NDK (CMake o ndk-build) → `lib/arm64-v8a/libgba2apk.so`.
- [ ] Adaptar el build de pokefirered (Makefile) a CMake/ndk-build, o invocarlo desde CMake con `ExternalProject`.
- [ ] Implementar HAL mínimo para que el juego arranque:
  - Inicialización de memoria (EWRAM, IWRAM, VRAM, etc.)
  - Loop principal del juego
  - VBlank
- [ ] JNI bridge: `nativeInit`, `nativeFrame`, `nativeSetInput`, `nativeGetFrameBuffer`, `nativeSave/Load`.
- [ ] Actividad Android (Java) que llama al loop nativo en un hilo dedicado.
- [ ] `build.bat` que ejecuta todo el pipeline (seccion 2.5) y genera `build\app-final.apk`.

**Entregable:** APK que arranca y muestra algo (aunque sea negro) sin crash.

---

### Fase 4 — Hardware GBA (PPU, APU, DMA, save)
Objetivo: que el juego sea jugable y correcto.

Tareas:
- [ ] **PPU:** implementar modos 0-5 (tile, bitmap), sprites, blending, ventanas → framebuffer 240x160 (RGB565/RGB888).
- [ ] **APU:** canales PSG + DMA (Direct Sound) → mezcla → buffer → AAudio.
- [ ] **DMA:** transferencias de memoria (incl. HBlank/VBlank DMA).
- [ ] **Timers:** timers de 16 bits con prescalers.
- [ ] **Input:** mapeo de botones GBA a touch + (opcional) gamepad.
- [ ] **Save:** flash (128 KiB) / EEPROM (512 B-8 KiB) / SRAM → archivo en `Context.getFilesDir()`.
- [ ] **RTC** (si aplica): reloj real para eventos del juego.

> Muchas de estas piezas ya existen en emuladores (mGBA). Se pueden reutilizar como bibliotecas nativas bajo licencia compatible (mGBA es MPL-2.0). Reutilizar el código de PPU/APU de mGBA acelera mucho y no contradice "no emulador" del *código del juego* (el juego corre nativo; solo el hardware se emula, lo cual es inevitable).

**Entregable:** juego jugable de principio a fin.

---

### Fase 5 — Renderizado y audio en Android + optimización
Tareas:
- [ ] Subir framebuffer a textura OpenGL ES; upscale con shader (nearest-neighbor o HQ2x opcional).
- [ ] Frame pacing: sincronizar con VSync (Choreographer / `eglSwapBuffers`).
- [ ] Audio: buffer circular, baja latencia con AAudio.
- [ ] Optimización:
  - `-O3 -flto -march=armv8-a+simd` para ARM64.
  - SIMD (NEON) en PPU (mezcla de capas, conversión de color).
  - Evitar asignaciones en el loop caliente.
  - Profiling con Android Profiler.
- [ ] Soporte de múltiples densidades de pantalla y orientación.

**Entregable:** APK con rendimiento estable a 60 FPS en dispositivo de gama media.

---

### Fase 6 — Empaquetado, firma y distribución personal
Tareas:
- [ ] Configurar `build.bat` para release (sin debug flags).
- [ ] Firmar APK con keystore personal del usuario (apksigner).
- [ ] zipalign final.
- [ ] Probar en dispositivo real y en emulador Android.
- [ ] Documentar instalación (sideload).

**Entregable:** `app-final.apk` instalable.

---

### Fase 7 (futuro) — Conversor genérico
Investigación para soportar ROMs arbitrarios (no solo FireRed):
- Recompiladores estáticos ARM→C existentes (p. ej. `recomp`, `gbarecomp`).
- Lifting ARM7TDMI → IR → C/C++.
- Generación automática de HAL por juego (detección de mapper/save type).
- **Estimación:** proyecto independiente de meses/años; no recomendado como siguiente paso.

---

## 4. Estructura de directorios propuesta

```
GBA2APK/
├── PLAN.md                      # este archivo
├── README.md
├── .gitignore
├── roms/                        # ROM del usuario (GITIGNORED)
│   └── (Pokemon - FireRed ...gba)
├── docs/
│   ├── ROM_ANALYSIS.md
│   └── LEGAL.md
├── tools/
│   └── rom_header.py            # análisis del ROM
├── pokefirered/                 # submodule/clone de pret/pokefirered (GITIGNORED o submodule)
├── android/                     # proyecto minimalista estilo apkc
│   ├── AndroidManifest.xml
│   ├── res/                    # layouts, drawables, values
│   ├── src/                    # Java Activity, UI, JNI
│   ├── cpp/                    # código nativo + CMakeLists.txt
│   ├── jni/                    # (alternativa) Android.mk para ndk-build
│   ├── assets/                 # assets crudos
│   ├── lib/                    # .so precompilados por abi (opcional)
│   ├── build.bat               # pipeline apkc (comandos secuenciales)
│   └── keystore.jks            # (gitignored) firma personal
└── scripts/                     # helpers de build
```

---

## 5. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| pokefirered no compila bit-exact con tu ROM | Verificar revisión exacta; probar Rev 0/Rev 1. |
| Compilar pokefirered para Android es complejo (dependencias, Makefile) | Usar CMake con ExternalProject o portar manualmente; empezar con un subset. |
| PPU software es lenta en gama media | SIMD NEON + upscale por GPU; considerar renderizado de tiles por GPU. |
| Audio con latencia alta | AAudio en modo exclusivo; buffer pequeño. |
| Legal: distribución del APK | Uso personal únicamente; no publicar. |
| Sin toolchain instalado | Fase 0 requiere instalaciones con permiso explícito. |

---

## 6. Orden de ejecución recomendado

1. **Pedir permiso** para instalar JDK + Android Studio + NDK + Git + CMake.
2. Fase 0 → Fase 1 (análisis del ROM, sin dependencias externas, se puede hacer ya).
3. Fase 2 (clonar pokefirered, validar hash).
4. Fase 3 (port mínimo).
5. Fase 4 (hardware).
6. Fase 5 (optimización).
7. Fase 6 (APK final).

---

## 7. Lo que NO haremos (y por qué)

- **No** un emulador genérico empaquetado (el usuario lo descartó).
- **No** instalar nada sin permiso explícito.
- **No** modificar el ROM original.
- **No** distribuir el APK públicamente.

---

## 8. Estado actual

Enfoque pivoteado a **recompilación estática** (cross-compilation), no emulación:

- ✅ **Recompilador** (`tools/recompiler.js`) — lee el ROM byte a byte, calcula entry point, desensambla ARM7TDMI y **transpila a C**. Verificado con la ROM de Pokémon FireRed (BPRE).
- ✅ **Pipeline cross-compile**: `ROM → recompiler.js → C → clang(NDK) → libgba2apk.so (AArch64) → APK`. Verificado con llvm-readelf: `.so` AArch64 nativo con `gba_run_recompiled`.
- ✅ **Runtime de hardware** (`android/cpp/gba_runtime.c`) — memoria mapeada GBA + PPU. Es la única capa "emulada" (hardware, no CPU).
- ✅ Toolchain, UI táctil, ROM embebida, APK instalable.

### Qué queda para un juego completo
1. Traducir el resto de instrucciones ARM y el conjunto Thumb completo en el recompilador.
2. Construir el dispatcher de bloques (enrutado de `gba_goto` a bloques recompilados) para cubrir todo el código, no solo el bloque inicial.
3. Completar PPU (modos tile + sprites), APU, DMA, timers, save (flash 128K).
4. Probar en dispositivo y afinar.
