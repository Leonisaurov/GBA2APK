# GBA2APK - Android (build minimalista estilo apkc)

Sin Gradle ni Android Studio. Pipeline de comandos secuenciales en `build.bat`.

## Variables de entorno requeridas

```
JAVA_HOME   = C:\Users\leoni\tools\jdk-17
ANDROID_HOME= C:\Users\leoni\Android\Sdk
NDK_HOME    = C:\Users\leoni\Android\Sdk\ndk\26.1.10909125
```

Asegúrate de que `JAVA_HOME\bin`, `ANDROID_HOME\platform-tools`, `ANDROID_HOME\build-tools\34.0.0` y `NDK_HOME` estén en `PATH`.

## Build

```
cd android
build.bat
```

Salida: `build\app-final.apk`

## Instalar

```
adb install build\app-final.apk
```

## Estructura

- `AndroidManifest.xml` - manifest
- `res/` - recursos (strings, layouts)
- `src/` - código Java (Activity, JNI)
- `cpp/` - código nativo C (gba2apk.c, gba_hal.c/.h, pokefirered/)
- `jni/` - Android.mk / Application.mk (ndk-build alternativo)
- `assets/` - assets crudos
- `build.bat` - pipeline de 7 pasos

## Estado

Pipeline validado. El APK (`build\app-final.apk`, ~5 MB) incluye un **emulador GBA escrito en C** (CPU ARM7TDMI + PPU + memoria) con la ROM embebida.

## Probar en dispositivo

1. Activa "Depuración USB" en el dispositivo Android.
2. Conecta por USB y verifica:
   ```
   adb devices
   ```
3. Instala y ejecuta:
   ```
   adb install build\app-final.apk
   adb shell am start -n com.gba2apk/.MainActivity
   ```
4. Controles táctiles: mitad izquierda = D-pad, mitad derecha = A. (B/L/R/Start pendientes de mapear).

El audio (APU), los timers y el guardado (flash 128K) están pendientes de afinar en hardware.
