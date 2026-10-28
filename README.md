# GBA2APK

Conversor de ROM Game Boy Advance a APK Android **jugable y de alto rendimiento**, sin emulador: el código del juego se recompila a código nativo (ARM64) y solo la capa de hardware (PPU/APU/DMA/save) se emula.

**ROM de trabajo:** Pokémon FireRed (USA/Europe) Rev 1 — cartucho propio del usuario.

## Estado actual

- ✅ Plan detallado (`PLAN.md`)
- ✅ Análisis del ROM (`docs/ROM_ANALYSIS.md`)
- ✅ Toolchain minimalista instalado (JDK 17, Android SDK, NDK r26, Git)
- ✅ **Recompilador estático** (`tools/recompiler.js`): lee el ROM byte a byte, desensambla ARM7TDMI y lo **transpila a C**, luego cross-compila a **ARM64 nativo** con NDK — sin intérprete de CPU
- ✅ Pipeline completo: ROM → recompilador → C → clang(NDK) → `.so` AArch64 → APK
- ✅ APK generado con la ROM y el código recompilado nativo
- ✅ UI con controles táctiles (SurfaceView)
- ⏳ Traducción completa de todas las instrucciones ARM/Thumb y hardware (PPU/APU/timers/save) a perfeccionar sobre dispositivo

## Estructura

```
GBA2APK/
├── PLAN.md                  # plan por fases
├── README.md                # este archivo
├── .gitignore
├── docs/                    # ROM_ANALYSIS.md, LEGAL.md
├── tools/                   # rom_header.js
├── pokefirered/             # clone de pret/pokefirered (gitignored)
└── android/                 # proyecto minimalista estilo apkc
    ├── AndroidManifest.xml
    ├── res/, src/, cpp/, jni/
    ├── build.bat            # pipeline de 7 pasos
    └── README.md
```

## Build rápido

```bat
cd android
build.bat
```

Salida: `android\build\app-final.apk`. Instalar con `adb install build\app-final.apk`.

## Variables de entorno

```
JAVA_HOME   = C:\Users\leoni\tools\jdk-17
ANDROID_HOME= C:\Users\leoni\Android\Sdk
NDK_HOME    = C:\Users\leoni\Android\Sdk\ndk\26.1.10909125
```

## Legal

Uso personal únicamente. No distribuir el APK (contiene assets protegidos por copyright de Nintendo/Game Freak). Ver `docs/LEGAL.md`.
