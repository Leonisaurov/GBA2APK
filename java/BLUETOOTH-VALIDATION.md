# Validación del enlace Bluetooth Classic en Android

**Contrato limitado**: RFCOMM Classic seguro, dos Android ya emparejados, UUID
de servicio común, rol anfitrión e invitado elegidos por las personas. No BLE,
descubrimiento, visibilidad Bluetooth, ubicación ni promesa de reconectar
solo. La simulación JVM no concede permisos Android ni establece un bond.

## Qué hay y qué falta

La app directa (`java/AndroidManifest.xml`, min SDK 24) y la generada
(`factory/ChildManifest.xml`, min SDK 26) apuntan a SDK 34. Ambas declaran
`BLUETOOTH` limitado a API 30, `BLUETOOTH_CONNECT` y la función Bluetooth
como opcional. No hay punto de entrada de UI para `BluetoothLink`.
El adaptador comprueba permiso desde API 31, extrae `BluetoothAdapter` del
`BluetoothManager`, distingue por fallo común radio apagada/adaptador ausente,
comprueba `BOND_BONDED` al marcar y crea un socket seguro. No concede, no
solicita, no enciende, no escanea. El listener RFCOMM **no comprueba** que el
peer aceptado sea el dispositivo que el usuario eligió, ni su bond antes de
envolver el socket. Seguridad de enlace no equivale a autorización de la
app: conservar la validación de identidad de peer como requisito del host;
rechazar y cerrar sockets ajenos antes de transferirlos al juego. Un UUID
fijo identifica el servicio, no al usuario ni un secreto.

| Sistema en que se instala | Ruta para estos APK target 34 | Fuente y alcance |
| --- | --- | --- |
| API 24–30 (hija desde 26) | `BLUETOOTH` de manifiesto, sin diálogo de Nearby Devices. Solo conexión/lista previamente emparejada. No añadir `BLUETOOTH_ADMIN` ni ubicación si no se descubre. | [Permisos Bluetooth Android](https://developer.android.com/develop/connectivity/bluetooth/bt-permissions): separa comunicación y descubrimiento legacy. |
| API 31–32 | `BLUETOOTH_CONNECT` es runtime; pedir al usar la función, no al inicio. La aprobación de Nearby Devices no enciende la radio ni crea el bond. | [Permisos Bluetooth Android](https://developer.android.com/develop/connectivity/bluetooth/bt-permissions): distingue CONNECT, SCAN y ADVERTISE y el diálogo. [API BluetoothAdapter](https://developer.android.com/reference/android/bluetooth/BluetoothAdapter): CONNECT para lista emparejada, escucha y solicitud de encendido en apps target 31+. |
| API 33–35 | Igual; `enable()`/`disable()` fallan en apps normales target ≥33 en Android ≥13. Solicitar `ACTION_REQUEST_ENABLE` o guiar a Ajustes; respetar cancelación. | [Cambios target 33](https://developer.android.com/about/versions/13/behavior-changes-13), [encendido y estado](https://developer.android.com/develop/connectivity/bluetooth/setup). Los permisos de app y el diálogo de encendido son distintos. |
| API 36+ | Conservar lo anterior; probar pérdida de claves y nueva sesión. No depender de un broadcast nuevo para dar por cerrado o restaurado un socket. | [Android 16 para todas las apps](https://developer.android.com/about/versions/16/behavior-changes-all) documenta cambio de pérdida del bond; [cambios target 36](https://developer.android.com/about/versions/16/behavior-changes-16) documentan comportamientos/eventos nuevos y variación OEM. [Android 17](https://developer.android.com/about/versions/17/behavior-changes-all) describe el reemparejamiento del sistema y que `ACTION_KEY_MISSING` puede posponerse hasta que ese intento falle. No es una garantía para cada teléfono o para el target 34. |

[API BluetoothDevice](https://developer.android.com/reference/android/bluetooth/BluetoothDevice#createRfcommSocketToServiceRecord(java.util.UUID))
documenta SDP, autenticación y cifrado del método seguro. La
[guía de conexión](https://developer.android.com/develop/connectivity/bluetooth/connect-bluetooth-devices)
explica que el sistema puede presentar pairing al conectar peers no unidos;
nuestro dial intencionalmente no usa esa ruta y remite a Ajustes. La guía
también recomienda cancelar un descubrimiento en curso por rendimiento:
`cancelDiscovery()` requiere SCAN en apps target ≥31 (y ADMIN en legacy según
la API del adaptador). No copiar esa llamada en la ruta CONNECT-only ni ampliar
permisos para una operación que el proyecto no inicia. Si más adelante se
añade búsqueda/visibilidad, reabrir la decisión de permisos y privacidad.

## Flujo UI/lifecycle recomendado (aún no implementado)

1. Al pulsar **Enlace Bluetooth**, comprobar disponibilidad de hardware y
   permiso. En API ≥31 preguntar solo CONNECT cuando corresponda; si se
   deniega, la partida local sigue funcionando. Mostrar contexto cuando
   `shouldShowRequestPermissionRationale` lo indique. Un resultado falso de
   esa API no diferencia por sí solo primer intento, bloqueo por política y
   denegación persistente. No abrir diálogos repetidos: pulsación explícita
   para reintentar y acceso opcional a ficha de ajustes de la app si ya no se
   puede volver a solicitar.
2. Si hay permiso pero radio apagada, mostrar una acción **Activar Bluetooth**
   (intento de sistema, no cambio silencioso). Al volver, volver a consultar
   permiso/estado; no interpretar el resultado de un diálogo como estado
   permanente. Radio no disponible y radio apagada son estados diferentes.
3. Listar solo `getBondedDevices()`. Si no está el peer, guiar al
   emparejamiento en Ajustes de ambos teléfonos y refrescar al regresar.
   Bond en caché no garantiza alcance, claves válidas ni escucha activa.
   Tanto anfitrión como invitado aceptan su rol/peer por separado. Conservar
   la ruta RFCOMM segura; no retroceder automáticamente a socket inseguro.
4. Bloquear solo al worker en `accept/connect`; cancelar mediante `close()`.
   El controlador del intento debe poseer listener/dial/socket, tolerar
   `SecurityException` después del precheck y convertir excepción de permiso,
   radio apagada/EOF y fallo de E/S en estado visible y cierre del enlace.
   En el hilo de juego, perder el buzón desconecta la sesión; nunca asumir que
   la ronda interrumpida se puede ejecutar de nuevo. [API BluetoothSocket](https://developer.android.com/reference/android/bluetooth/BluetoothSocket)
   documenta bloqueo y cierre.
5. Al recrear Activity, restaurar solo datos mínimos de UI (petición/rol,
   si sigue siendo válido) y volver a registrar callbacks de resultado; no
   serializar sockets ni reanudar automáticamente un intento en proceso nuevo.
   Con AndroidX registrar callbacks incondicionalmente en el mismo orden;
   si se mantienen APIs base, manejar `onRequestPermissionsResult` y
   `onActivityResult` con códigos/estado explícitos. Revisión preferida:
   estado de UI redibujado sin solicitud ni worker duplicados al rotar y cierre
   limpio/reintento con nueva conexión si el proceso muere.
   [Activity Result](https://developer.android.com/training/basics/intents/result)
   explica recreación y restauración adicional de estado.
6. En `onResume`, antes de usar la función y cuando falle una operación,
   releer permiso/estado; puede revocarse desde Ajustes o por auto-reset
   ([permisos runtime](https://developer.android.com/training/permissions/requesting),
   [hibernación](https://developer.android.com/topic/performance/app-hibernation)).
   La revocación puede matar el proceso; probar tanto reinicio frío como
   fallo observable sin proceso nuevo, sin exigir un callback tras la muerte.

## Matriz reproducible

En cada ejecución guardar versión de los dos Android, fabricante/modelo, build
APK/target, transporte, rol de cada lado, permiso, adaptación/pareado, y estados
resultado/cierre (no direcciones Bluetooth en informes públicos). Probar directa
y generada por separado debido a paquete, instalación y grants independientes.

| Nivel | Estímulo | Resultado esperado / límite |
| --- | --- | --- |
| JVM | `bash java/check-virtual-link.sh`; pruebas de flujo UI con proveedor de estado inyectado cuando exista | Puerto/session y workers ante demora/corte; una falsa denegación comprueba respuesta del controlador, no el permiso real ni Prompt. |
| SDK | Compilar ambas salidas y correr `aapt2 dump permissions <apk>` | CONNECT, BLUETOOTH con límite 30; no SCAN/ADVERTISE/location en este perfil. Solo empaquetado. |
| Android instrumentado 31+ | APK nuevo sin grant; petición tras pulsar, Permitir, Denegar y denegar repetido; recrear Activity durante diálogo y retornar | El permiso real cambia o sigue denegado; no socket si falta; callback al controlador actual, no doble prompt. Probar también salida hacia Ajustes y retorno. |
| Android instrumentado 31+ | Caso separado con permiso concedido por prueba, después revocar desde Ajustes o ADB en otra ejecución | Estado concedido y ruta de precheck antes; tras revocar volver a estado sin permiso, cierre o reinicio limpio. No confundir grant de prueba con cobertura del diálogo. |
| Android 24–30 soportado | Inicia enlace con radio apagada/encendida; usa receptor conocido | No pedir CONNECT; si apagada, debe poder cancelar el diálogo/seguir local. Fija el piso de API de la variante. |
| Dos teléfonos físicos, idealmente OEM distintos | 31/32, 33–35 y 36+ según disponibilidad: activar/cancelar, no emparejado, emparejado, escucha correcta/ausente, peer equivocado, apagar radio o perder bond durante ronda, recuperar permiso y nueva sesión | Verificar registro/IRQ y cierre de los dos lados. Aceptar tiempos, textos y rutas de ajustes variables, no aceptación automática de peer ajeno ni desbloqueo falso. |

En dispositivo de laboratorio y para la instalación de prueba, estos comandos
son estados controlados, **no** el flujo que utiliza la app distribuida:

```sh
P='paquete.de.la.instalacion.de.prueba'
PERM=android.permission.BLUETOOTH_CONNECT
adb shell dumpsys package "$P"
adb shell pm grant "$P" "$PERM"       # caso de post-concesión, API >=31
adb shell pm revoke "$P" "$PERM"      # proceso/instrumentación pueden terminar
adb shell pm clear-permission-flags "$P" "$PERM" user-set user-fixed
```

La guía de [permisos runtime](https://developer.android.com/training/permissions/requesting#inspect-denial-status)
documenta `USER_SET`, `USER_FIXED` y limpiar flags. La
[GrantPermissionRule](https://developer.android.com/reference/androidx/test/rule/GrantPermissionRule)
evita el prompt y su grant persiste durante la instrumentación; separar caso
de revocación. [La documentación de Emulator](https://developer.android.com/studio/run/emulator-networking)
enumera perfiles Classic/BLE en imágenes compatibles API 31+, no certifica
este par RFCOMM ni la radio de los OEM. Sin Android instrumentado aquí, la
evidencia local es compilación y JVM, no se ejecutó ninguno de esos casos
Android ni se comprobó hardware.
