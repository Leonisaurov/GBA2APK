# Humo Android del APK autónomo

El [workflow](../../.github/workflows/android-emulator-smoke.yml) usa la demo ARM/Thumb original de
[java/tests/fixture.js](../../java/tests/fixture.js). Genera la Fábrica con el backend SDK,
traduce y firma el juego con GBA2APK_FACTORY_DETACHED=1 y verifica su manifiesto, firma
y archivos. Instala únicamente el APK de juego, no la Fábrica, en un AVD limpio API 34 x86_64.

La actividad debe seguir al frente con el mismo PID y mostrar las franjas y el marcador blanco
dibujados por el código traducido. La cruceta derecha debe desplazarlo y Start devolverlo al
centro. El test no acredita audio (AVD sin audio), Link, guardados, hardware, juegos comerciales,
otras ABI ni la interfaz de la Fábrica.

Solo el repositorio Leonisaurov/GBA2APK y su rama respaldo-gba2apk-2026-11-30 pueden
ejecutar el job. Se activa en pushes que cambian el pipeline o sus entradas. No hay
PR, cron, matriz, caché ni permisos de escritura. La ejecución manual necesita que GitHub
conozca la definición en la rama predeterminada; el push a la rama autorizada no tiene
esa condición y el guard impide correr allí el job aunque se publique la definición.
Las ejecuciones de la misma rama se cancelan si se reemplazan y tienen límite de 25 minutos.

No usa BIOS, ROMs comerciales, guardados, dispositivos del usuario ni secretos.
Solo en fallo sube logs y PNG del AVD sintético durante siete días. No sube APKs, ROMs o claves.

- [ReactiveCircus v2.38.0](https://github.com/ReactiveCircus/android-emulator-runner/releases/tag/v2.38.0)
  y [entradas del SHA fijado](https://github.com/ReactiveCircus/android-emulator-runner/blob/a421e43855164a8197daf9d8d40fe71c6996bb0d/action.yml).
- [Ubuntu 24.04 hospedado](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md),
  [aceleración en runners Linux](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)
  y [KVM](https://developer.android.com/studio/run/emulator-acceleration). Se exige KVM;
  el runner actualiza el parche de su imagen y Google el canal estable del emulador e imagen.
- [ADB](https://developer.android.com/tools/adb),
  [formato raw de screencap de API 34](https://github.com/aosp-mirror/platform_frameworks_base/blob/android-14.0.0_r1/cmds/screencap/screencap.cpp)
  y [workflow_dispatch](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch).
- Chequeo de imagen sin Android: python3 factory/ci/smoke-pixels.py --self-test.
