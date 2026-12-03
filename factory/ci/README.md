# Humo Android del APK autónomo

La prueba principal es el [arnés en el host](../../.github/workflows/host-harness.yml):
Node y JVM verifican la traducción sin cartucho, la separación de código en ROM y RAM y
el transporte virtual, sin instalar ni arrancar un AVD. Para cambios del traductor, comparar
resultados, cuadros y estados contra referencias independientes en el arnés; Android no
reemplaza esa evidencia.

El [workflow puntual de Android](../../.github/workflows/android-emulator-smoke.yml) usa la
demo ARM/Thumb original de [java/tests/fixture.js](../../java/tests/fixture.js). Construye
la Fábrica con APKC (SDK opcional), comprueba el hijo sin cartucho y prueba en un AVD limpio
API 34 x86_64 únicamente la integración con ART, instalación y controles Android. El
[piloto de exportación](../../.github/workflows/factory-ui-synthetic.yml) cubre
DocumentsUI/SAF, que no se puede validar desde la JVM.

El [run verde 46811271886](https://github.com/Leonisaurov/GBA2APK/actions/runs/46811271886)
confirma arranque en frío e instalación en Android API 34 x86_64, dibujo y controles en ART:
la cruceta movió el marcador de x=124 a x=172 y Start lo devolvió a x=124,
con el mismo proceso. La corrida 46813752118 falló antes de arrancar Android por
espacio del runner; no prueba una regresión del APK.

La actividad debe seguir al frente con el mismo PID y mostrar las franjas y el marcador blanco
dibujados por el código traducido. La cruceta derecha debe desplazarlo y Start devolverlo al
centro. La prueba estándar no acredita audio (AVD sin audio), Link, guardados, hardware,
juegos comerciales ni otras ABI. El [piloto puntual verde 47062134260](https://github.com/Leonisaurov/GBA2APK/actions/runs/47062134260)
sí verificó que la Fábrica exportó la demo a través de SAF, que el archivo era firmado
y sin ROM ni compilador empaquetados, y que ese mismo APK dibujó y respondió a controles
en el AVD. No es una prueba de compatibilidad con otras ROMs.

Solo el repositorio Leonisaurov/GBA2APK y su rama respaldo-gba2apk-2026-11-30 pueden
ejecutar el job. Un push normal no arranca el emulador, aunque cambien la Fábrica,
Java, el compilador o las pruebas. Solicitar Android solo al cierre o para una pregunta
concreta de la plataforma, por ejemplo exportación por SAF, permisos o una API del sistema
no cubierta por el arnés. Los marcadores explícitos de la rama de respaldo son
`[run-android-smoke]` (integración Android al cierre),
`[run-android-factory-export]` (selector y exportación) y
`[run-android-link]` (integración de Wi-Fi Android que requiera ese escenario puntual).
La ejecución manual sigue sujeta a que GitHub conozca la definición en la rama
predeterminada. No hay PR, cron, caché ni permisos de escritura. No iniciar un AVD para
validar instrucciones, recursos, cuadros o lógica ya reproducibles en el arnés.
Para Bluetooth, separar permisos y APIs Android de fidelidad de radio o negociación
entre dispositivos: un AVD no certifica el hardware físico.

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

## Propuesta pendiente: fixture público externo opt-in

Mantener el smoke sintético del arnés como prueba principal. Agregar en JVM,
un único candidato público y reproducible. Apotris GBA v4.2.0 es un candidato para
**título, menú y una reacción de juego acotada**; no marcarlo como PASS hasta que se
reproduzca la ruta traducida completa y su control. [Página oficial de la versión](https://akouzoukos.com/apotris/downloads)
y [ZIP GBA publicado por el autor](https://apotrisstorage.blob.core.windows.net/binaries/Apotris-v4.2.0GBA.zip).
El SHA-256 **del miembro .gba**, no del ZIP, observado en la referencia es
`4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b`.
Es prueba de esa edición y ruta, no de todos los modos ni de otros cartuchos.

1. Guardar en el repo solo el manifiesto de prueba (origen/revisión, hashes y límites),
   las entradas, los criterios y un oráculo de huellas/mediciones generado aparte.
   Usar una única URL HTTPS fija; fijar también el SHA-256 del ZIP una vez medido
   y documentar el miembro exacto antes de habilitar la descarga en CI. Limitar tiempo
   y tamaño comprimido/descomprimido, comprobar hashes, leer únicamente el miembro
   permitido sin extraer rutas del ZIP y fallar sin usar mirrors ni versiones alternativas.
2. Usar un directorio efímero separado, sin cachés. Ejecutar el escenario en JVM.
   Si al cierre queda una pregunta específicamente de Android, correr como máximo
   ese escenario en un solo AVD con límite adicional de dos minutos. La comprobación
   debe pedir pantalla semántica y contraste al pulsar un control frente a no pulsarlo;
   proteger el chequeo comparando contra una referencia independiente. No reutilizar
   el verificador de franjas de la demo. Si la traducción o el tiempo no permiten
   eso, dejar el escenario externo como diagnóstico local, no relajar el smoke.
3. No subir ni guardar en caché el ZIP, la ROM, recursos, APK, guardados, capturas
   o logs crudos del externo. Su diagnóstico público se limita a nombre de fase,
   métricas numéricas y PASS/FAIL. No dejar que el glob de artefactos sintéticos
   alcance los archivos del externo; limpiarlos también al fallar.

**Activación futura:** en la rama de respaldo, permitir el escenario solo por un
tráiler exacto `CI-External: apotris-v4.2.0` en el último commit de un push
que ya pase el filtro de rutas. Leer el mensaje como datos del evento (no interpolarlo
como código), exigir una línea exacta y mapearla a la única entrada del manifiesto.
Sin tráiler, no descargar ni ejecutar nada externo. Un commit vacío no satisface
el filtro de rutas. Usar el mismo runner estándar; sin cron, matriz, runner grande
ni servicios de pago. [GitHub documenta el uso de runners estándar gratis para repos públicos](https://docs.github.com/en/billing/concepts/product-billing/github-actions);
no se presupone esa condición si el repo vuelve a ser privado.

No publicar el workflow en la rama predeterminada para habilitar un botón. GitHub
[requiere que el archivo exista allí para aceptar `workflow_dispatch`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch),
incluso si se pasa `gh workflow run --ref respaldo-gba2apk-2026-11-30`.
Si algún día la definición llega allí con autorización, añadir manualmente solo
una opción enumerada con resultado por defecto desactivado; el guard del job
sigue aceptando solo la rama de respaldo.
