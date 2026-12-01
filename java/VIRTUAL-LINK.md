# Prueba determinista del enlace GBA sin Android

`JAVA_HOME=/ruta/al/jdk bash java/check-virtual-link.sh`

Dos estados `MultiplayerSerial` y dos sesiones `MultiplayerSession` reales usan
los extremos de un cable virtual. No se abre ningún socket ni se inicia Android.
El reloj avanza manualmente: cada tick entrega como máximo un fragmento por
dirección; se conservan los bytes en orden. Se usa `LinkConnection` para
codificar y decodificar cada trama completa, no para repetir el parser sobre
fragmentos ni para simular el comportamiento de una lectura Android bloqueada.
El corte descarta las colas y hace visible el cierre. Esto modela una rotura del
canal fiable, no una pérdida silenciosa de datagramas.

| Perfil | Modelo de admisión previo a la sesión |
| --- | --- |
| Bluetooth clásico | Permiso explícito en el modelo y dispositivos emparejados. |
| USB IP | Permiso explícito en el modelo, red USB disponible y dirección asignada. Sin cambio automático a Wi-Fi. |

Son estados inyectados, no permisos reales del sistema. La prueba cubre demora,
fragmentación, FIFO, cierre a mitad de una respuesta, estado/error/IRQ y una
reconexión con una conexión nueva. No comprueba radios, flujo de permisos de
Android, cables OTG, dispositivos USB reales ni tiempos de la GBA.

Para extenderlo a dos juegos traducidos, usar el mismo extremo
`MultiplayerSession.Mailbox` por instancia y avanzar cable y sesiones desde
el hilo propietario del arnés, sin temporizadores de pared. La capa de registros
y el IRQ del juego deben verificarse por separado al integrar `Game`. Para una
demo de depuración se puede ofrecer «Enlace virtual» con esos mismos estados,
sin sustituir el transporte de la app publicada ni afirmar detección física.

El mismo comando ejecuta una segunda prueba con los trabajadores reales de
`LinkMailbox` y `LinkConnection` sobre streams JVM controlados. La prueba libera
los bytes por fases, verifica que el lector ya consumió un prefijo de la
respuesta y comprueba que el juego no recibe nada antes de completar el
frame. Un segundo corte dentro de `readFully` comprueba cierre de workers y
error de sesión. Los plazos de pared ahí sólo evitan que un fallo cuelgue la
prueba; no determinan la entrega de bytes.

En el repositorio con la integración SIO de `Game`, ejecutar también
`JAVA_HOME=/ruta/al/jdk bash java/check-link-game.sh`. Arranca dos instancias
reales del juego con un programa ARM sintético traducido a Java, borra el
cartucho antes de ejecutarlo, enchufa un extremo del cable a cada `Game`
y avanza las tres partes manualmente. Los perfiles Bluetooth y USB IP verifican
que la instrucción huésped inicia la ronda, los primeros fragmentos no
generan IRQ, los registros reciben el intercambio completo y un corte
durante otra respuesta produce IF/error sin publicar datos parciales.
