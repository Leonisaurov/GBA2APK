# Auditoría y prioridades de GBA2APK

El contrato es **traducir una ROM a código y recursos de Android**, sin
leer la ROM original ni ejecutar un intérprete de CPU en la app. Una
prueba que solo termina o que supera una escena no demuestra ese
contrato. La unidad de trabajo será una clase de comportamiento con
casos independientes, criterios de aceptación y un límite explícito.

## Criterio de traducción y adaptación

1. **Entender la estructura:** distinguir instrucciones, entradas a código
   copiado a RAM, tablas, metadatos y recursos por sus productores y
   consumidores. Conservar unidades, límites, formato y caminos de control.
   Un literal vecino no prueba qué rama se ejecutó ni qué recurso eligió.
2. **Traducir la función:** emitir instrucciones del juego como código
   ejecutable de Android y representar los recursos verificados por tipo,
   no volcar segmentos de ROM como respaldo. Relacionar cada lectura o
   efecto con su origen, formato y destino, incluida la selección dinámica
   entre alternativas demostradas.
3. **Adaptar el contexto:** si Android provee otra interfaz, conservar el
   comportamiento observable por el juego. Por ejemplo, el enlace preserva
   palabras, roles y terminación del puerto GBA, pero su transporte es
   una sesión Android local. La adaptación no elimina ni inventa efectos.
4. **Verificar o declarar el límite:** comparar traducciones, estados y
   casos negativos; usar juegos distintos como contraste, nunca como
   motivo para una excepción por dirección o título. No distribuir una
   ROM con un intérprete ni encubrir una región que no se pudo traducir.


### Tres niveles que no se deben confundir

- **Traducción estática de la máquina:** descompone ARM/Thumb y emite
  asignaciones, ramas y operaciones Java antes de compilar la APK. Conserva
  el modelo de registros; no ejecuta opcodes ARM/Thumb en Android. Es una
  base de corrección, no el diseño nativo que buscamos.
- **Recuperación de estructuras y efectos:** sustituye un grupo demostrado
  por objetos o acciones verificables. Por ejemplo, un CpuSet de una paleta
  comprobada se convierte en colores RGB explícitos y una llamada para
  aplicar la paleta. El adaptador preserva lo que el juego puede observar,
  incluso para caminos que todavía conservan el modelo del GBA.
- **Lógica y experiencia Android:** recuperar subsistemas reconocibles
  como escenas, presentación, entrada, audio o guardado, y darles
  interfaces Android sin volver a interpretar instrucciones. Un recurso
  tipado o una pantalla que arranca no demuestra que se haya recuperado
  toda la lógica del juego, ni que se conozca su código fuente original.

El informe `--audit` separa evidencia de estas capas en `semanticRecovery`.
Los sitios de instrucción y las operaciones tipadas pueden solaparse; no
son numerador y denominador de un porcentaje de conversión nativa.

## Inventario

El [inventario reproducible de instrucciones](java/ISA-COVERAGE.md) separa
semántica diferencial, admisión, rutas de RAM y fidelidad temporal.

| Área | Base que existe | Qué falta y cómo demostrarlo |
| --- | --- | --- |
| Decodificación ARM/Thumb | Inventario Thumb y comparaciones de instrucciones con registros, flags y memoria. | Barrer familias ARM con combinaciones de condiciones, registros, alineación y excepciones. Separar codificación rechazada, efecto incorrecto y tiempo desconocido. |
| Flujo de control y código en RAM | Saltos directos e indirectos acotados; pruebas de reubicación, interworking e invalidación en RAM. | Construir un análisis común de flujo y procedencia entre funciones: un valor puede venir de un literal, una copia, un callback o un retorno. Separar destino imposible, desconocido y comprobado. Demostrar el mismo patrón con registros, compiladores y órdenes de copia distintos. El código generado o modificado sin prueba debe seguir rechazándose. |
| Recursos y efectos | Hay modelos con límites para mosaicos, mapas, texto, audio, guardado y estructuras de arranque. | Hoy demasiadas pruebas redescubren el recurso para cada consumidor. Compartir el hecho de origen/tipo, anchura, límites, destino y efectos en registros. Usar un único plan de lecturas verificadas. Después extenderlo a rangos, descartes y efectos que atraviesan llamadas. Comparar bytes y estado fuera del rango, además del resultado visible. |
| Bus, DMA, vídeo, audio y BIOS | Registros y servicios probados por separado; ocho ROMs públicas exactas en la última comparación completa de ese grupo. | La referencia BGX tiene 318 píxeles distintos aunque el mosaico de sprites coincide. El DMA debe llevar progreso y ciclos entre líneas, no aplicar una ráfaga como una operación instantánea. Verificar ambos órdenes en el borde, reinicio, repetición, IRQ y audio; separar fidelidad de servicio BIOS, periférico y temporización. Quedan BIOS, sonido y configuración no modelados. |
| Arranque y guardado | Arranque desligado, Flash/SRAM/EEPROM acotados, guardado normal y Continue reproducidos en más de una cadena. | Cruzar SDKs, tamaños, errores de medio, reinicio y reanudación. Separar guardado normal del estado instantáneo de la app. Un guardado bueno no certifica el flujo completo de juego. |
| Compilador reproducible | Node y Rhino emiten el mismo Java en pruebas seleccionadas; matriz con diario reanudable. | Medir paridad por cada clase de recurso y revisar límites de memoria, tamaños de método y tiempo de compilación. Registrar cobertura, fallos y casos omitidos por separado, con revisión y perfil exactos. Aislar las rutas diagnósticas históricas del flujo normal: el arnés todavía incluye un callback Flash específico de FireRed en modo **con ROM** y la fábrica conserva recursos Snek de diagnóstico. |
| Android y funciones de app | El diseño incorpora controles, audio y persistencia; las pruebas actuales son de JVM. | Instalar y probar el APK, comprobar rendimiento, ciclo de vida, accesibilidad, aspecto/control nativo y guardado. Después estados, retroceso, trucos y enlace según el [plan de app](ROADMAP.md). No se da por hecho soporte Android por una prueba de host. |

## Orden de ejecución

1. **Una capa común para lecturas verificadas.** Consolidar la composición
   de las pruebas existentes, evitar que una prueba de recurso silencie
   otra y publicar sitios, responsables y conflictos. Es un paso de
   integración, no una afirmación de que ya existe una IR de efectos.
2. **Procedencia y efectos reutilizables.** Extraer hechos de instrucciones
   y de sus saltos, unir caminos conservadoramente y propagar argumentos y
   retornos. Representar operaciones con semántica (por ejemplo, copia
   ordenada de un rango), no con una cadena de excepciones ligadas a
   direcciones de un juego. Migrar primero carga, copia y reubicación:
   son causas comunes de los fallos que vimos en aplicaciones distintas.
3. **Reloj de periféricos.** Probar el planificador por evento y el avance
   de DMA por unidad sin perder semántica de bus. Comparar referencias de
   hardware y fixtures de bordes. No compensar un desajuste añadiendo una
   excepción por coordenada, imagen o ROM.
4. **Contrastar el conjunto.** Añadir casos diferenciados por tipo de
   instrucción, recurso, tamaño, compilador y variante; incluir casos que
   deben ser rechazados. Usar juegos y ROMs públicas como validación
   externa de lo construido, no como lista de casos para implementar.

No se abre la ROM en ejecución, no se permite una copia genérica de
cartucho como atajo y no se cuentan los casos pendientes como aprobados.

## Línea base de compilación estática

Se midió la primera revisión de la capa común con perfil vacío y salida
sin cartucho. Se usaron FireRed, Apotris y Armwrestler como programas de
contraste, sin trazar partidas. Las ROMs no se distribuyen.

| Programa | Tope solicitado alcanzado | Saltos indirectos sin resolver desde la entrada (sin retornos) | Sitios con lecturas verificadas | Sitios con más de una regla |
| --- | --- | ---: | ---: | ---: |
| FireRed | Sí (84 000) | 490 | 39 | 0 |
| Apotris | Sí (9 000) | 265 | 69 | 2 |
| Armwrestler | No (9 000) | 8 | 0 | 0 |

Estos conteos son candidatos de análisis, no porcentajes de compatibilidad.
El tope de dos programas deja código sin examinar. Cero sitios protegidos
significa que esa capa no intervino, no que todas las lecturas sean
desconocidas. En los tres hay saltos Thumb por registro sin resolver; esa
familia, junto con el rastreo de argumentos y de retornos, es una prioridad
más defendible que el siguiente punto de bloqueo de un juego.

El descubrimiento local de copias a RAM comparte un mismo análisis Thumb
para CpuSet, CpuFastSet y DMA3. Conserva el origen literal y cada ruta
completa por separado; no arma argumentos combinando ramas incompatibles.
Una carga literal que también caiga dentro del banco candidato se rechaza.
Esto sigue siendo un análisis local y acotado: no resuelve valores
arbitrarios producidos por otras funciones ni analiza ROMs completas.

Ese análisis de constantes también se usa para encontrar destinos
calculados de `BX` y `MOV PC` en una secuencia lineal ya decodificada.
La salida conserva la instrucción y sus efectos; la prueba solo añade
el destino al grafo. El modo de destino de `BX` sigue dependiendo del bit
cero y `MOV PC` no cambia de modo. Una carga de origen desconocido no
autoriza un destino. Siguen pendientes las procedencias entre funciones,
los valores leídos de RAM y las alternativas con flujo no acotado.

La primera extensión entre funciones modela una llamada directa Thumb a
una rutina corta que termina en `BX LR` sin ramas ni efectos externos.
Interpreta los registros bajos que la rutina realmente usa o modifica,
sin presumir que respeta un convenio de llamadas. Se usa para argumentos
de copias y para destinos luego del retorno. Un destino corroborado desde
un llamador se añade al grafo, pero otras entradas a la continuación
siguen pendientes; una ruta comprobada no equivale a cubrir todas. Si la
rutina puede leer RAM, escribir memoria o hacer otra llamada, se rechaza
esa prueba en vez de inventar el resultado.

El resumen se origina en el `BL` que el traductor ya decodificó y
valida el prefijo de retorno hasta la transferencia. No depende del
orden de recorrido ni de que la continuación ocupe un solo bloque.
Se prueban tanto el retorno descubierto primero como el corte justo
antes del salto, sin borrar las demás entradas no demostradas.

La auditoría ahora separa los saltos por el registro de destino y la
instrucción adyacente que efectivamente lo escribe. Esto orienta la
siguiente prueba, pero no convierte una carga de pila en un retorno
demostrado. En los cuatro programas de contraste se repitió `BX`
después de una carga de pila como contexto frecuente. El próximo
análisis de flujo debe distinguir retornos con enlace restaurado de
destinos realmente calculados o cargados desde estructuras.

## Paso de temporización verificado de forma aislada

El núcleo `TimedDma` separa activación, lectura, escritura y finalización,
y conserva el cursor de cada canal. Su interfaz permite intercalar el
siguiente evento de bus con un corte de PPU o temporizador, además de
copiar el estado entre la lectura y la escritura. La prueba incluye una
ráfaga corta que termina antes de la próxima línea y una larga que solo
alcanza 111 de 240 escrituras al llegar a ella, con latencias explícitas
de la prueba. También distingue prioridades y cancelación antes de
adquirir el bus.

Para los retornos de pila, el módulo separado `thumb-stack-provenance`
sigue la identidad exacta de LR, los desplazamientos de SP y las
escrituras a sus ranuras. En una unión del grafo solo conserva hechos
comunes a todos los caminos. Las pruebas cubren entradas adicionales,
sobrescritura parcial, pila desequilibrada y llamadas opacas. La prueba
exige una región cerrada y pila normal; aún **no** se usa para reclasificar
saltos de producción hasta demostrar dichos límites y los efectos de las
llamadas en regiones reales.

`Game.advance` ya separa los vencimientos de temporizador, las muestras
de audio y los bordes de vídeo en orden cronológico. Así un temporizador
activado por DMA en HBlank no recibe ciclos de antes de su activación.
La regresión verifica el mismo estado con un tramo de reloj único o
dividido y la relación entre desbordamiento y HBlank. La ruta de DMA
predeterminada de `Game` todavía aplica una ráfaga atómica.

El arnés ya puede activar de forma experimental DMA RAM→RAM programado
para HBlank o VBlank. Sus lecturas y escrituras avanzan con el reloj de
dispositivos, y el siguiente bloque traducido espera si el bus está
ocupado. Hay pruebas de cruce de línea, de recarga, de cancelación y
de IRQ después de la última escritura. En producción sigue apagado:
aún no interrumpe un bloque en curso, no arbitra otros modos de DMA ni
soluciona el caso BGX de escritura directa a registros de vídeo. Para
ese caso siguen pendientes las esperas de bus en bloques de CPU, la
muestra al inicio de línea y la comprobación con el oráculo de imagen.
La ruta de DMA inmediata no se modifica.

`CpuCheckpoint` prueba de forma aislada el contrato de cesión: devuelve
un resultado de pausa distinto de bloque ausente, decide antes del efecto,
y conserva el PC arquitectónico y el modo ARM/Thumb como punto de
reanudación. Comparte ese punto con una interrupción simulada sin repetir
escrituras. Con `--cpu-checkpoints` el backend añade la ruta al Java emitido para
bloques cortos cuyos efectos completos se pueden dividir, verificados
sin ROM. Devuelve `MISSING` antes de ejecutar cualquier bloque fuera
del subconjunto; no combina un prefijo pausado con un bloque normal.
Faltan acoplar el reloj del bus y las IRQ reales al bucle principal;
la opción no modifica el comportamiento normal de la app.

Un arnés experimental conecta bloques reanudables sin ROM con el reloj de
`Game`: el DMA residente puede bloquear el próximo retiro en HBlank y el
cursor sobrevive un límite de cuadro sin repetir una escritura. El arnés
rehúsa BIOS/IRQ en esta ruta y no estima los wait states reales de cada
instrucción. Ningún APK activa por defecto esa ruta.

Una segunda opción experimental admite DMA de RAM materializada a
paleta o VRAM durante VBlank. Exige rango físico completo, configuración
capturada al habilitar, una sola transferencia sin contendientes y
terminación dentro del intervalo. Las pruebas distinguen 16/32 bits y
rechazan repetición, espejos, HBlank, fuentes opacas y transferencias
demasiado largas. El IRQ verifica el orden del modelo, no su ciclo
exacto en consola; no se declara resuelto BGX ni se cambia la ruta normal.

Un modelo independiente separa las escrituras de los registros afines
del origen capturado al principio de cada línea. Con transferencias por
etapas reproduce la imagen de referencia BGX; si aplica toda la ráfaga
antes de capturar, conserva las 318 diferencias. Esto orienta la futura
integración de HBlank, pero **no** es aún la salida de `Game` y no
demuestra cómo el hardware resuelve un empate de ciclo.
