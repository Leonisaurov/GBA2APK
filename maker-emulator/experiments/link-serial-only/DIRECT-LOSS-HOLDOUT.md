# Cable genérico de Maker: pérdida de una oferta o respuesta

Diagnóstico sobre Maker 0.1.30 (841a69f88c5dde6158f1691bf3c5eee603b85f32), no
sobre el mod co-op ni sobre un juego concreto. Ejecutar con mGBA host construido
de la misma fuente que usa Maker:

```sh
MGBA_SOURCE=/ruta/fuente-pinned MGBA_HOST=/ruta/mgba-host \
  bash maker-emulator/experiments/link-serial-only/check-direct-loss-holdout.sh
```

Dos núcleos mGBA reales, sin cartucho. La prueba simula la pérdida de eventos
por omisión en un canal en memoria; no rompe datagramas TCP, no usa una red
externa ni ejecuta Android. Se prueban las cuatro velocidades del cable y el
reloj que entrega palabras y levanta el flag IF de serie. Los casos conservan
los dos datos enviados, incluido un cambio posterior de SIOMLT_SEND, sin
inventar paquetes ni prestar una respuesta de otra ronda.

| Límite probado | Resultado |
| --- | --- |
| Se retiene OFFER | El padre ya está en DIRECT_LINK_WAIT; 256 intentos de slice máximo no cambian reloj, cuadro, registros de resultado ni IRQ. Reentregar la oferta exacta se admite una vez. |
| Se pierde ANSWER después de salir de la cola nativa | El receptor puede completar, llenar SIOMULTI y marcar IF; el padre sigue bloqueado sin recibir respuesta. Volver a inyectar el mismo OFFER en mGBA se rechaza y no reconstruye el ANSWER. |
| Prototipo: se retiene al receptor después de tomar ANSWER y se entrega la copia exacta retenida | Ambos completan una vez con la latencia de cable del núcleo. Un SEND cambiado después ya no cambia el dato capturado. Ronda/baud incorrectos y duplicados antes y después de la terminación no reactivan registros ni IRQ. |
| OFFER antes de que un receptor con guardReceiver haya preparado su envío | Está diferida y aún no hay ANSWER ni evento de terminación. Congelar aquí y esperar confirmación de ANSWER sería un interbloqueo. |

## Frontera para una implementación futura, no habilitada

1. El inicio de una ronda en el padre ya fija el dato y bloquea CPU. La
   contraparte legítima puede necesitar avanzar para elegir su dato: el
   receptor de Maker usa un guardia de hasta dos cuadros y admite juegos que
   reutilizan el dato anterior. No usar un MODE o un OFFER temprano como
   señal de que el juego ya está listo. El valor 1 de direct_link_transfer
   también indica oferta diferida, no sólo la espera nativa del padre.
2. En el receptor, el candidato a un nuevo bloqueo es **retirar el ANSWER
   exacto de la cola antes de otro slice**. El evento de terminación ya
   está armado en mGBA pero aún no debe ejecutar. Este límite pertenece al
   dueño de los cuadros, no al hilo de sockets. Enviar a la cola Java,
   escribir en TLS o vaciar el búfer no prueba recepción del otro lado.
3. Retransmitir y deduplicar sólo por encima del cable nativo con la sesión
   autorizada, época, ronda, papel, baud y contenido exactos, un caché
   acotado de la respuesta ya observada y confirmación explícita del otro
   extremo. No volver a invocar el cable para regenerar datos ni admitir
   una oferta distinta como si fuera el duplicado. Ambos extremos deben
   negociar esa variante; no cambiar los mensajes de las APK 0.1.30 ni
   hacer depender un juego antiguo de un nuevo paquete implícito.
4. En una conexión TLS/TCP íntegra, reintentos del transporte ya preservan
   orden e identidad; no reenviar el mensaje por una demora de red sin
   conocer el estado de la aplicación. Si se corta el flujo, no hay
   garantía simétrica sin un protocolo nuevo y más pruebas: una
   desconexión cerca de la confirmación puede dejar a los juegos en
   estados diferentes. Nunca afirmar que cancelar deshace una IRQ o
   intercambio visible, reanudar por un alias sin autenticar la sesión anterior, ni
   reinyectar una ronda antigua en un núcleo nuevo. La prueba retoma
   sólo con entrega conocida en su propio canal en memoria.

El timeout de espera de DirectLinkOwner es local (1.5 segundos); actualmente
cancelar desarma trabajos aún pendientes, no revierte los que ya terminaron
en el otro dispositivo. Una ampliación de tolerancia debe probar por separado
respuesta retardada, confirmación perdida cerca del commit, cierre durante
la ronda, retorno al menú, reutilización de SEND y flujo normal con la opción
desactivada. El arnés no sugiere probar a ciegas con guardados comerciales.
