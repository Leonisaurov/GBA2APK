# Evidencia de funcionamiento en Android sin teléfonos

La validación principal no requiere que alguien instale un APK. Cada resultado
debe separar el **contrato de Android** (documentación o AOSP), el **código real
ejercitado** y lo que el arnés no reproduce. Compilar, inspeccionar manifiestos
y pasar escenarios en una JVM son evidencias distintas; ninguna equivale a
validar teléfonos, controladores o comportamiento de fabricantes.

| Función | Contrato o fuente primaria | Evidencia del proyecto | Qué falta comprobar o reforzar |
| --- | --- | --- | --- |
| Arranque y firma | [InMemoryDexClassLoader](https://developer.android.com/reference/dalvik/system/InMemoryDexClassLoader): un búfer DEX desde API 26; el constructor para varios desde API 27. [Android Keystore](https://developer.android.com/privacy-and-security/keystore): proveedor y llaves del dispositivo. | La Activity tiene esa bifurcación de SDK. `factory/test.sh` retira la ROM y el paquete del traductor antes de compilar el juego, ejecuta código generado en JVM, firma con una clave de prueba e inspecciona el manifiesto binario. | Prueba negativa del selector del cargador para cero/múltiples DEX. ART, instalación y el proveedor AndroidKeyStore no se ejecutan en la JVM. |
| Cerrar, pausar y liberar | [Ciclo de vida de Activity](https://developer.android.com/guide/components/activities/activity-lifecycle). No depender de que el proceso siempre alcance la destrucción normal. | `MainActivity` invalida la sesión y su entrada en `onPause`; en `onDestroy` limpia los ejecutores. `check-app-pause.sh` prueba la coordinación; el diagnóstico Link prueba pérdida y una sesión nueva. `check-link-lifecycle-contract.sh` induce errores de permiso y E/S mientras el enlace está activo y verifica cierre único y callbacks obsoletos. | Variar el orden y retraso de callbacks, procesos recreados y permiso revocado antes y durante una sesión. El orden de Looper no se deduce de un test JVM. |
| Entrada | [Gestos multitoque](https://developer.android.com/develop/ui/views/touch-and-input/gestures/multi): el identificador permanece durante el gesto pero el índice puede cambiar, y cancelación termina el gesto. | La vista usa el identificador, comprueba qué índice se levantó y borra el estado al cancelar. El arnés `Headless` usa el mismo `TouchKeys` y comprueba una combinación de dos dedos. | Ampliar interacción en bordes, reordenación, dos dedos sobre un mismo botón, cambios de tamaño, rotación y teclas pegadas. El host no ejecuta `MotionEvent` ni la vista real de Android. |
| Guardado | [Almacenamiento específico de la app](https://developer.android.com/training/data-storage/app-specific) y [AtomicFile](https://developer.android.com/reference/android/util/AtomicFile). | El juego corre con guardado por identidad y un dueño de escrituras. `check-detached-save-media.sh` prueba el contenido de los medios del juego sin ROM; `check-instant-slots.sh` prueba el almacén aislado. | Probar pérdida de proceso en cada fase de escritura y reapertura; los slots están aislados, no se promete una UI instalada. |
| Audio | [AudioTrack](https://developer.android.com/reference/android/media/AudioTrack#write(short%5B%5D,int,int,int)): una escritura no bloqueante puede aceptar sólo un prefijo o cero muestras; `ERROR_DEAD_OBJECT` exige otro objeto. | `check-android-audio-contract.sh` ejecuta los métodos de producción con una salida guionada. El resultado contiene exactamente las muestras aceptadas en orden tras escrituras parciales, cero y recuperación. | No mide audio audible, latencia, resampling o dispositivos; no cubre desbordes prolongados del audio GBA ni enrutamiento estéreo. |
| Enlace | [Bluetooth](https://developer.android.com/develop/connectivity/bluetooth/bt-permissions), [NSD](https://developer.android.com/develop/connectivity/wifi/use-nsd) y [clasificación y visibilidad USB](LINK-ACCEPTANCE.md#si-el-cable-crea-una-red-pero-no-aparece-en-el-selector). | El diagnóstico visible de Link cubre juego, TCP real de host y adaptadores virtuales. La prueba de descubrimiento USB ejecuta el adaptador real con instantáneas simuladas. La prueba del paquete verifica permisos y no instala. | Los casos simulados deben distinguir estado de Android, apertura del transporte y éxito SIO. No predicen radio, controladores, permisos ni negociación de un cable físico. |

## Qué justifica añadir otra capa

- [Pruebas locales de Android](https://developer.android.com/training/testing/local-tests)
  y [Robolectric](https://developer.android.com/training/testing/local-tests/robolectric):
  introducir dobles o sombras sólo donde reproduzcan un contrato definido.
  Usar fallos de guardado, permiso y recursos como entradas controladas y no
  hacer pasar una prueba devolviendo siempre el resultado favorable.
- [Aceleración del emulador](https://developer.android.com/studio/run/emulator-acceleration):
  añadir un AVD reproducible si hay emulador, imagen y soporte de ejecución.
  En el entorno actual no hay KVM, AVD ni ADB disponibles; la [emulación
  sin aceleración](https://developer.android.com/studio/run/emulator-commandline)
  no es una base práctica para las regresiones. Esto no bloquea los arneses.
- Cuando cambie el SDK objetivo, las APIs del paquete o el transporte, volver
  a las fuentes oficiales y revisar sus supuestos. Si cambia la evidencia,
  actualizar el test y esta tabla; no borrar la incertidumbre de la tercera
  capa ni convertirla en una tarea pendiente del usuario.
