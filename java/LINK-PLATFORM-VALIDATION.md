# Enlace GBA: qué puede comprobarse sin teléfonos

La prueba de aceptación portable ejecuta **dos juegos traducidos sin ROM**.
Un cable virtual aplica las mismas tramas y estados del enlace, introduce
fragmentación y cortes, y permite comprobar palabras de los registros,
BUSY y la interrupción que ve la CPU. No sustituye la elección del peer
ni conceder permisos en Android. Los APK actuales incluyen selección para Bluetooth, Wi-Fi LAN y USB IP;
esta última requiere que el sistema ya haya establecido una red por cable.

## Tres capas y sus oráculos

| Capa | Lo que se puede automatizar | Lo que no demuestra |
| --- | --- | --- |
| Juego y sesión | `check-link-game.sh` y `check-virtual-link.sh`: dos `Game` con código ARM traducido, palabras, IRQ, corte entre bytes, EOF, abortos, reconexión, perfiles virtuales Bluetooth y USB IP. | Ciclos de cada bit del cable GBA o que Android permita una conexión física. |
| Decisiones de la app | Un controlador inyectable debe seguir la misma secuencia en pruebas JVM y Android: usuario elige transporte, permiso y estado se consultan antes de abrir, se confirma dispositivo/rol, cae el canal, se cierra y la partida local sigue. Simular revocación entre comprobación y apertura, pérdida de red/asignación, resultados obsoletos al rotar, peer incorrecto y cierre con una ronda en curso. El cable simulado actual no suplanta las APIs Android. | Diálogo real, comportamiento del fabricante o concesión automática del permiso. |
| Integración Android y hardware | Inspeccionar con `aapt2 dump permissions` el APK directo y el APK hijo; verificar en Android instrumentado primera petición, denegación, revocación y reconstrucción de Activity cuando exista la UI. | El SDK solo prueba compilación/empaquetado. El radio, sus claves y el rol USB negociado quedan como matriz de interoperabilidad, no como requisito para cada regresión. |

## Orden de entrega

1. **Bluetooth Classic con dispositivos ya emparejados.** En Android 12+
   pedir `BLUETOOTH_CONNECT` al entrar a la opción, no al abrir la app.
   Permiso, radio encendida y dispositivo emparejado son tres estados
   diferentes. Comprobarlos por separado y ofrecer un reintento explícito.
   Confirmar el peer en ambos lados; un UUID de servicio no lo autentica
   ante la app. Evitar agregar escaneo, visibilidad o ubicación si no se
   van a usar. Véase [matriz Bluetooth](BLUETOOTH-VALIDATION.md) y
   [permisos Bluetooth de Android](https://developer.android.com/develop/connectivity/bluetooth/bt-permissions).
2. **USB como transporte opcional.** Para la ruta existente el sistema ya
   debe exponer una red USB y una dirección; un cable no concede tal red.
   Al perder la dirección o la red elegida, cerrar esa sesión y explicar
   la causa. No pasar silenciosamente a Wi-Fi ni aceptar una dirección de
   otra red. La ruta AOA, si se implementa, tiene su propio dispositivo,
   permiso y ciclo de desconexión. Véase [negociación USB](USB-NEGOTIATION.md).
3. **TCP local si cambia el target.** Ambos APK apuntan a SDK 34. La
   documentación vigente de [permiso de red local](https://developer.android.com/privacy-and-security/local-network-permission)
   indica que al apuntar a SDK 37 o superior se protege el acceso local:
   para sockets directos habrá que revisar `ACCESS_LOCAL_NETWORK` o
   selección mediada por el sistema. No añadirlo ni pedirlo como requisito
   actual de estos APK target 34. Revalidar la ruta aplicable a USB IP al
   hacer ese cambio de target.

La [documentación de redes del emulador Android](https://developer.android.com/studio/run/emulator-networking)
enumera perfiles Bluetooth Classic/BLE en imágenes compatibles a partir de
API 31. No implica compatibilidad de dos perfiles RFCOMM en una instalación
determinada ni emula el rol de un cable físico. Este entorno solo ha tenido
SDK de compilación para estas pruebas: no se ejecutó ningún AVD, ADB,
controlador Bluetooth/USB ni teléfono. El arnés JVM es la regresión base;
si se habilita Android instrumentado, se añade otra capa sin reemplazarla.
