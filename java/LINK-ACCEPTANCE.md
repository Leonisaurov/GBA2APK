# Aceptación del enlace en dos Android

**Experimental, sin validación física documentada.** «Enlace conectado»
confirma que el transporte se abrió. No prueba que el puerto serie haya
negociado ni que el juego haya intercambiado datos. Anotar por separado:
transporte, negociación SIO multijugador y resultado del juego. No cubre todos
los modos de serie, sincronización eléctrica, GBA física ni USB directo AOA.

## Preparación

- Dos teléfonos A/B con el mismo APK firmado y misma compilación (anotar SHA
  del APK y origen/commit), modelos, Android y transporte. Instalar primero y
  dejar cada app en primer plano, sin redirigir automáticamente entre
  interfaces. Empezar con copias descartables de guardados.
- Smoke: usar dos instancias de un juego compatible con SIO multijugador y
  acordar de antemano el flujo y resultado visibles (p. ej. datos diferentes
  en A y B e intercambio comprobable en ambos). Un juego comercial es una
  muestra, no la prueba determinista. Anotar pantalla/punto de reintento.
- Para certificar datos deterministas en teléfono, preparar un APK diagnóstico
  separado del juego, con dos roles seleccionables y resultados visibles.
  Debe usar exactamente el mismo menú/transportes y el bus SIO del runtime
  (no simular un segundo peer, ni usar un socket de depuración). El arnés
  JVM ya aporta el patrón, pero no instala ese APK diagnóstico.

## Matriz por transporte

| Transporte | Preparar y abrir | Negativos mínimos |
|---|---|---|
| Wi-Fi LAN | Conectar A y B a la misma Wi-Fi local confiable; no hace falta salida a Internet. A: **Enlace → Wi-Fi local → Anunciar partida**. B: **Buscar partidas**, elegir la oferta de A. A confirma la IP del invitado. Repetir mediante **Introducir IP y puerto** con los datos de la pantalla de A. | Cancelar descubrimiento, quitar anuncio antes de elegir, denegar invitado en A; confirmar que no adjunta sesión. Repetir con IP/puerto incorrecto y con otro segmento o aislamiento de clientes. El peer no debe buscarse por datos móviles/default. Apagar Wi-Fi durante una ronda y volver a abrir anuncio manualmente. |
| Bluetooth Classic | Emparejar A/B desde Ajustes y habilitar Bluetooth. Android 12+: autorizar «Dispositivos cercanos» a cada APK. Tras conceder, volver a **Enlace** y seleccionar el otro teléfono emparejado. A usa **Anfitrión Bluetooth**, B **Invitado Bluetooth**. Apagar Wi-Fi/datos si el teléfono lo permite para descartar que la comunicación dependa de red IP. | Denegar permiso o cerrarlo y comprobar que no conecta; conceder no debe abrir socket automáticamente. Probar radio apagada y equipo no emparejado mediante **Diagnóstico Bluetooth**. Cancelar A mientras espera sin invitado. Si hay tercer equipo ya emparejado, verificar que A no entregue la sesión al MAC que no seleccionó. Apagar Bluetooth durante una ronda. |
| USB sobre red IP | Ambos Android 12+, cable de datos y una red ya expuesta a las apps como USB, con IP de A y B y ruta directa. Desactivar Wi-Fi/datos si la política del teléfono deja disponible la red USB. **Enlace → USB por red → Diagnóstico USB** en ambos. A elige **Anfitrión por USB** y su IP local USB. B elige **Invitado por USB**, su IP local USB y la IP/puerto anunciados por A. A aprueba. Repetir con Wi-Fi como red predeterminada para descartar migración. | Cable de sólo carga o ninguna red visible: anotar **no aplicable** para esa pareja, no «falló GBA». Probar puerto erróneo, rechazo explícito, desconexión durante espera y cable retirado durante una ronda. Ethernet o VPN no sustituyen una red USB válida. Reinsertar cable y repetir diagnóstico/selección, no continuar la sesión antigua. |

El anuncio/controles de consentimiento Wi-Fi o USB no autentican por sí solos
el juego o la identidad del usuario. Probar en red local privada y no aprobar
un origen inesperado. Bluetooth selecciona un equipo emparejado conocido.

## Si el cable crea una red pero no aparece en el selector

El APK actual apunta a Android API 34. El selector exige que Android haga
visible la red mediante `getAllNetworks()` y la etiquete explícitamente como
`TRANSPORT_USB`. Hay dos causas distintas de una lista vacía:

- Android documenta que una app con objetivo anterior a API 35 necesita
  solicitar explícitamente `NET_CAPABILITY_LOCAL_NETWORK` para ver redes
  con esa capacidad, entre ellas el lado que comparte por USB.
  [Referencia de Android](https://developer.android.com/reference/android/net/NetworkCapabilities#NET_CAPABILITY_LOCAL_NETWORK).
- El código de AOSP puede etiquetar interfaces del cliente de red por USB
  como `TRANSPORT_ETHERNET` según la configuración del fabricante. El
  selector USB actual no admite esa clasificación.
  [Código de EthernetTracker en AOSP](https://android.googlesource.com/platform/packages/modules/Connectivity/+/2795a1afb0a2ce2e9c0e6d583b677c388d346353/service-t/src/com/android/server/ethernet/EthernetTracker.java).

Para separar ambas causas en la prueba física, registrar primero la
enumeración actual. Si se instrumenta una versión diagnóstica para API 35+
o API 34 con extensión U 12+, comparar con una observación pasiva y acotada
(`registerNetworkCallback` con `LOCAL_NETWORK`, sin activar una red ni pedir
Internet). En ambos teléfonos registrar por separado el tipo anunciado, si
hay dirección y si hay una ruta directa al par. Invertir el rol USB sin
cambiar primero los roles del juego. Una red visible sólo por observación
adicional o clasificada como Ethernet se registra como **límite de
descubrimiento**, no como fallo de intercambio SIO. No habilitar selección
automática de Ethernet, Wi-Fi ni datos móviles para completar el caso.

## Prueba común y resultados a registrar

1. Abrir transporte con A anfitrión y B invitado; registrar qué muestra cada
   pantalla antes y después de confirmar. Sin activar el multijugador del
   juego no anotar SIO como aprobado. Intentar dos anfitriones (y dos invitados)
   como control negativo: nunca deben producir un intercambio.
2. En el diagnóstico determinista, A carga SIOMLT_SEND con `0xca21`, B con
   `0x7e19`; el anfitrión inicia y ambos verifican SIOMULTI0/1 en ese orden
   y SIOMULTI2/3 a `0xffff`. Anotar ID/roles, BUSY al arrancar y su caída,
   y IRQ serie (IF bit 7) sólo cuando está habilitada. Repetir con valores
   distintos, incluido `0xffff` como dato legítimo. Fallar ante dato viejo,
   invertido, ronda duplicada o completar sin peer. Alternar roles y repetir.
3. Desconectar en espera y en mitad de una ronda, usando tanto el botón como
   retirar el transporte o enviar un teléfono al fondo. La app no se debe
   colgar; observar pérdida/cierre y comprobar que no completa una ronda con
   datos anteriores. Reconectar explícitamente y verificar otra ronda con
   valores nuevos. Anotar tiempo medido y si hubo que reiniciar el juego:
   no esconder un bloqueo tras reabrir la app.
4. Por fila guardar APK/commit, A/B y Android, caso, tres resultados
   (transporte/SIO/juego), error/tiempo observado y evidencia. No registrar
   MAC/IP privadas completas en informes compartidos si no hacen falta.
   Estados: aprobado, falló, no aplicable o pendiente. Hoy queda **pendiente**
   la prueba de teléfonos.

## Controles reproducibles en host

Desde la raíz, con `JAVA_HOME` y, opcionalmente, `ANDROID_JAR` definidos:

```sh
bash java/check-link-transports.sh
bash java/check-link-attempt.sh
bash java/check-link-session.sh
bash java/check-link-game.sh
bash java/check-lan-discovery.sh
bash java/check-usb-discovery.sh
bash java/check-wired-link.sh "$ANDROID_JAR" # quitar el argumento si no hay SDK
```

Esto cubre framing/TCP loopback, cancelación y plazos locales, negociación en
memoria/TCP y, en `check-link-game.sh`, dos instancias Game con instrucciones
ARM traducidas, registro SIO y `0xca21`/`0x7e19`. LAN y USB incluyen políticas
simuladas; la compilación SDK no ejercita descubrimiento NSD, conectividad de
fabricante, RFCOMM, cables, cuadros visibles de un juego ni permisos reales.

### Fixture visual en host

`bash java/check-link-diagnostic.sh` fabrica un cartucho ARM original de
4 KiB, lo traduce sin cartucho, borra el archivo y arranca dos `Game` usando
`TcpLink` y `LinkMailbox` de producción en loopback. El guest (no el arnés)
lee KEYINPUT y MMIO, elige rol con **A** (anfitrión) o **B** (invitado),
escribe SIOMLT_SEND, inicia sólo desde el anfitrión, verifica los cuatro
slots, BUSY despejado e IF serie. Expone los últimos registros observados
en EWRAM `0x02000000..0x0200000f`. El color se dibuja en el framebuffer del
juego: azul esperar botón, amarillo esperar enlace/ronda, verde datos
validados, rojo rol incorrecto/error/datos inválidos. El arnés verifica
roles invertidos, selección incompatible y que no haya falso verde sin par.

El primer diagnóstico es de una ronda: se reinician ambas instancias para
repetir y amarillo puede esperar indefinidamente si no hay par. Para
dispositivos falta ensamblar un APK diagnóstico explícito, usando el
mismo `MainActivity`, perfil sin cartucho, controles A/B y transportes de
producción; no agregar sockets al fixture. Antes de dar por aceptada la
matriz física hacen falta además reinicio/segunda ronda con datos distintos,
leyenda accesible, espera con límite y diagnóstico visible de pérdida.

### Sustituto virtual para Bluetooth y USB-IP

El mismo comando corre ese diagnóstico, sin cambiar el código del
guest, sobre los dos adaptadores de pruebas de
`VirtualMultiplayerCable`. Los ticks ordenan latencia y fragmentos de
tres bytes; el encuadre y el protocolo SIO siguen usando código de
producción. La prueba verifica puertas virtuales de permiso,
emparejamiento Bluetooth, red USB y dirección USB; corta una respuesta
parcial con ambos extremos ocupados (rojo en ambos, no verde ni registro
de éxito), y luego verifica verde y los cuatro slots en dos instancias
nuevas. Abrir el transporte virtual por sí solo deja amarillo. La
recuperación es una sesión nueva, no reanudación de una ronda abortada.

Esto aumenta la cobertura del protocolo, MMIO y render ante flujos de
bytes controlados. No ejecuta el SDK de Android ni demuestra permisos
reales, RFCOMM, rutas USB de un fabricante o radios/cables. El
loopback TCP real es un control adicional, no una certificación de
Wi-Fi física. Si no hay teléfonos disponibles, ésta es la evidencia
reproducible; no marcar la matriz física como aprobada.

### Contrato de coordinación de la Activity (sin Android)

`bash java/check-link-lifecycle-contract.sh` ensaya intercalados explícitos
de callbacks tardíos con las clases reales `LinkAttempt`, `LinkConnection`
y `GamePlayback`. El modelo no compila ni instancia `MainActivity`:
ejercita el contrato de comparación por identidad y encolado de esa
clase, no el orden del Looper ni una revocación física. Comprueba un
resultado posterior a pause/destroy, un intento reemplazado, una
notificación tardía de pérdida, el fallo de apertura que corresponde
a un permiso retirado, un attach encolado invalidado y el cierre único
del recurso subyacente aunque se ordene cerrar dos veces.

En el código Android la salida de primer plano se corta en `onPause`
(no depende de `onStop`); `onDestroy` repite la limpieza y conserva una
salida fuera de UI si llega un resultado después de cerrar el executor.
La respuesta a permiso sólo muestra un mensaje: no reabre un socket ni
elige otro peer. Puede notificar tarde porque ese callback no comprueba
foreground. La apertura consulta otra vez el permiso; después de
conectar, no hay un observador propio de revocación: la implementación
reacciona si el SO/session provoca error o cierre, no promete detectar
toda revocación de forma inmediata. Este probe no certifica esas rutas
del SO ni el cierre físico de RFCOMM.

La variante en sesión activa usa `LinkMailbox` real y un backend JVM
controlado por latches: pone el reader en espera, dispara una excepción
al leer o al escribir, confirma cierre subyacente único y ausencia de
nuevos envíos, y entrega la notificación de pérdida después de instalar
un reemplazo. La notificación antigua no toca el reemplazo. El orden
de ese callback sigue siendo un modelo de Activity, no Android real.

El mailbox trata `IOException` y `SecurityException` del transporte como
pérdida de enlace: se cierra una sola vez y los hilos de I/O finalizan
sin propagar la excepción. El dueño puede detectar el cierre; un aviso
tardío no cierra una sesión de reemplazo. Se verificó con excepciones
inducidas en lectura y escritura, no con una revocación real de Android.
Una plataforma que no notifique ningún error sobre el socket ya abierto
requeriría una política u observador de permiso separado.
