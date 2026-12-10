# Partidas en la misma Wi-Fi: descubrimiento LAN

El componente Android usa DNS-SD de `NsdManager` sobre mDNS
(`_gba2apk._tcp.`), sin broadcast UDP propio. No inicia automáticamente
anuncios, búsquedas ni sockets.

1. **Anfitrión:** en la acción explícita de anunciar, crear `LanDiscovery`,
   conseguir `wifiAddress()` y abrir el listener TCP en esa IP concreta
   (`TcpLink.listen(ip, 0)`); pasar el puerto real a `advertise`. La tarjeta
   pública contiene un identificador aleatorio de esa operación, tipo y
   puerto. No se añade TXT, nombre personal, ROM, MAC ni SSID. DNS-SD siempre
   entrega al invitado la dirección técnica de la red necesaria para TCP.
2. **Invitado:** en la acción de buscar, llamar `browse`. Los callbacks de
   descubrimiento entregan una lista de hasta 32 ofertas y retiran las que
   notificó el sistema como perdidas. La selección explícita de un objeto
   `Offer` autoriza `resolve`, pero no inicia una conexión. Después de
   confirmar la oferta, usar `lan.connect(ip, port, timeout)` en el worker
   y cerrar el descubrimiento cuando el socket esté abierto o se cancele.
3. El resolvedor acepta el nombre/tipo de la oferta aún visible, un puerto
   válido y una IPv4 privada en el mismo prefijo Wi-Fi (ni la propia IP ni
   red/broadcast). No hace consultas a nombres introducidos por el peer
   ni acepta una dirección pública. El socket se crea en el objeto
   `Network` comprobado, no en el default, para no saltar a VPN/celular.
   mDNS no autentica un anfitrión: un vecino puede anunciar un nombre de
   este tipo. Aceptación de peer y compatibilidad de protocolo deben
   verificarse antes de enlazar una partida.
4. Cerrar `LanDiscovery` en salida/cancelación y cerrar el listener TCP
   por separado. En el anfitrión, retirar anuncio al aceptar un invitado
   si la sala ya no admite más. Una instancia sólo sirve para una
   operación. Callbacks de NSD se entregan en el hilo principal; sólo el
   TCP de conexión se ejecuta en worker.

**Alcance:** Android API ≥33 limita el registro y la búsqueda al objeto
Wi-Fi; se valida el `Network` cuando NSD lo devuelve. En Android anterior,
los overloads de NSD son globales; se rechaza la operación si Android
expone además una red Ethernet, USB o VPN, y se comprueba el prefijo y
la ruta Wi-Fi antes de usar cualquier oferta. No es una prueba de
aislamiento de paquetes en esos Android. No se soportan IPv6-only, Ethernet
ni hotspot que Android no exponga como red Wi-Fi. Un AP de invitados con
aislamiento entre clientes, filtrado multicast o un cortafuegos puede
bloquear descubrimiento o TCP pese a compartir SSID. No hay relay ni
fallback automático.

El manifiesto necesita `INTERNET`, `ACCESS_NETWORK_STATE` y
`CHANGE_WIFI_MULTICAST_STATE`. Se adquiere un multicast lock mientras
dura el descubrimiento/anuncio en primer plano y se suelta al cerrar;
Android lo necesita manualmente antes de T Extensions 7. La documentación
de [NSD](https://developer.android.com/reference/android/net/nsd/NsdManager)
explica registro, callbacks, overloads por red y multicast. El target
actual 34 no añade un diálogo de dispositivos cercanos sólo para NSD/TCP.
Para target 37+ Android documenta [protecciones LAN](https://developer.android.com/privacy-and-security/local-network-permission):
el picker del sistema puede conceder acceso a un servicio elegido, o
se evalúa el permiso runtime si se mantiene una lista propia y se
necesita acceso amplio/escucha. No se implementa esa migración aquí.

```sh
bash java/check-lan-discovery.sh /ruta/al/sdk/platforms/android-35/android.jar
```

El comando verifica por JVM la política de nombres, puertos y prefijos,
y compila el adaptador Android contra el SDK. No prueba visibilidad mDNS
ni AP. En Android, probar anuncio voluntario, lista, elección, desaparición
al retirar, cancelación durante resolución, descenso/cambio de Wi-Fi y
dos teléfonos en red de invitados con aislamiento (se espera que falle
sin intentar otra ruta).

## Menú Android

En **Enlace > Wi-Fi local**, el anfitrión pulsa **Anunciar partida**:
solo entonces se abre una escucha en la IPv4 Wi-Fi existente y un puerto
efímero. Android publica el anuncio y también muestra la IP y puerto
para usar si multicast está bloqueado. El invitado elige **Buscar partidas**
y selecciona una de la lista; si se pierde el anuncio, desaparece. Puede
usar **IP manual**, que solo acepta una IPv4 de la subred Wi-Fi actual
y no busca DNS ni cambia de red.

El anfitrión debe aceptar la IP entrante antes de entregar el socket al
juego. El invitado espera esa aceptación por el mismo transporte, en el
trabajador de I/O, antes de iniciar la sesión. Es un control de consentimiento,
no autenticación ni cifrado: usar solo entre equipos de una red confiable.
Salir, rechazar o cancelar cierra el socket y el anuncio o búsqueda.
Una vez aprobado, cada juego debe activar su modo multijugador.

Los casos JVM comprueban selección estricta de endpoint, IP manual,
aceptación enmarcada, lectura de dirección entrante y timeout. Una
compilación de la APK no verifica descubrimiento o juego por Wi-Fi físico.

La espera de consentimiento del invitado tiene un plazo total para toda
la trama, no un plazo que se renueva por byte. Un anfitrión silencioso
o que entregue la trama a cuentagotas no puede prolongarla. Cancelación,
rechazo y expiración no se revierten con pulsaciones tardías. Una oferta
retirada antes de establecer TCP se rechaza; retirar el anuncio después
de aceptar es normal y no invalida el consentimiento ya recibido.
