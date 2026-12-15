# Cobertura del traductor GBA2APK

**Criterio de aceptación:** el resultado se mide por instrucciones,
estructuras y estados verificados, no por cuánto se ha recorrido en un juego.
El objetivo es traducir GBA a código para Android antes de distribuir
el APK. El arnés comprueba Java sin cartucho en ejecución; las pruebas de
Android y de experiencia de juego se registran por separado.

## Qué verifica cada familia y qué sigue abierto

| Familia | Evidencia reproducible | Brecha que sigue abierta |
| --- | --- | --- |
| ARM7TDMI, ARM y Thumb | Inventario de las formas Thumb-1; oráculos de registros, flags, memoria y alineación; casos explícitos de bancos de registros y retornos de excepción. MRS y MSR se prueban en los siete modos, con instrucciones condicionales, operandos de registro e inmediatos y los bancos de estado guardado. Los usos de un SPSR inexistente o de un modo inválido al escribir el estado en modo privilegiado se notifican en vez de simular un banco ficticio. Se rechazan codificaciones posteriores cuando se distinguen de ARMv4T. | No se probaron exhaustivamente las combinaciones ARM, los casos impredecibles, las excepciones del hardware ni sus tiempos exactos. |
| Flujo de control y código en RAM | Saltos indirectos cerrados, tablas de destinos, reubicación por DMA/CpuSet, enlaces entre ARM y Thumb, invalidación tras escrituras. La prueba STMIA demuestra desde el binario que una sola instrucción ARM configura DMA3 para instalar un banco ARM en EWRAM o Thumb en IWRAM. Usa los valores reales de registros, conserva la actualización de base cuando corresponde y vuelve a cerrar el banco si se modifica su espejo. También se comprueban tres escrituras STR separadas al DMA, incluso con alias, reutilización de un mismo registro otro orden de origen y destino, o constantes que ARM forma con rotación del inmediato, suma/resta y OR. Si el programa separa el contador y la activación en dos escrituras de 16 bits, el arnés comprueba ambos órdenes de configuración con código ARM y Thumb, coteja el contador en vivo y conserva la anchura de la última escritura. El último acceso no puede sustituir una copia si los registros reales del DMA no coinciden. En una copia mixta, las regiones cerradas pueden aislarse de las no clasificadas. Las referencias al estado de biblioteca C y sus tres flujos se inicializan solo cuando hay consumidores y memoria de destino comprobables. | Los destinos no acotados, los solapamientos ambiguos y el código generado o modificado arbitrariamente en RAM siguen abiertos. Una zona no clasificada no se entrega como datos ni se ejecuta. |
| Recursos y estados raros | Formatos BIOS probados por separado. Dos ROMs sintéticas fuerzan una condición poco frecuente y comparan que se cargue el recurso correcto por código traducido. OBJ prueba las 16 paletas, 4/8 bpp, geometría, mapeo 1D/2D, volteo, transparencia y sustituciones de color. | Las pruebas no certifican el algoritmo de aparición de un shiny en un juego concreto. La prueba de escalares acotados conserva solo los campos de 8, 16 o 32 bits que se leen con una dirección conocida tras varios pasos. Se verifica la copia de referencias a cadenas hacia la pila, incluso con pasos por registros altos que sobreviven a una llamada y un prefijo de origen excluido, y se comprueban el texto ASCII, su terminador y el rechazo de bytes vecinos no clasificados. Una rutina ARM comprobada (incluida su reubicación en RAM) recibe referencias de texto solo desde la llamada autorizada, sin exponer la tabla completa. También se verifica una tabla dispersa de 136 referencias con entradas vacías y longitud calculada por desplazamiento antes de preparar el marco de pila. También se prueban literales que llegan a un lector de cadenas comprobado, incluso a través de un adaptador de argumentos. Eso no acredita su renderizado ni otros formatos de texto. Se traducen etiqueta, longitud y puntero de segmentos de datos cuando coinciden el índice contiguo y el uso comprobado en una llamada Thumb; los bytes del segmento permanecen opacos salvo cuando otro consumidor demuestra copias de mosaicos de 32 o 64 bytes a VRAM. Los mosaicos probados se copian exactamente, sin modificar sus vecinos. Se cubren también bordes de segmentos y cambios de página en atlas de 780 y 1,020 mosaicos, incluidos los índices inmediatamente anterior y posterior. Se preservan los indicadores de los índices de atlas verificados en llamadas Thumb repetidas, con ventanas desplazadas, desplazamientos en registro o direcciones interiores que se calculan y se recuperan de la pila, incluidos los desplazamientos alineados calculados a partir de datos en ejecución. Una escritura incompatible invalida la prueba de esa dirección. Se comprueban las tablas pareadas de escala y máscara de mosaicos, y los tamaños de transferencia a VRAM: todos los índices válidos de dos diseños coinciden y el siguiente se rechaza. La detección de recursos LZ77 con destino asignado al vuelo sigue el argumento a través de registros temporales, llamadas directas y colas, y verifica referencias repetidas, límites de RAM y lecturas fuera del sitio autorizado. Faltan familias de tablas, fuentes y recursos compartidos o elegidos por lógica que todavía no se ha podido acotar. |
| Sistemas de la consola | Pruebas separadas de interrupciones, gráficos, efectos y audio, entrada, temporizadores, SRAM, Flash y EEPROM. Las llamadas ArcTan y ArcTan2 se verifican en ARM y Thumb contra vectores de punto fijo separados. Se prueba el reinicio de RAM, pantalla, DMA, temporizadores e interrupciones por máscara, incluido que un DMA programado no se dispare después de reiniciarlo. Stop congela el reloj y admite el despertar por teclas, incluso al restaurar un punto de control; SoundBias conserva los bits de PWM al ajustar el nivel final. | Se prueban las máscaras de IE e IME y el reconocimiento independiente de flags de IF por byte. Se verifican los cuatro contadores, divisores y cascadas, incluyendo recarga, paro y petición de interrupción. El DMA se comprueba en los cuatro canales, con transferencia inmediata, VBlank y HBlank incluso al cruzar un cuadro en el mismo lote de ciclos. También se prueba la sincronización de DMA3 con las 160 líneas de pantalla, el apagado automático y que el reloj de pantalla no active el modo de solicitud externa del cartucho. No hay certificación de sincronización exacta; faltan más drivers y variantes de dispositivo, incluida la inicialización BIOS dedicada de sonido y SIO. Pendientes: reactivación Stop por enlace/cartucho y rampa analógica/PWM de SoundBias. El protocolo de enlace y la UX Android se prueban aparte. |
| Validación externa | Pruebas de hardware públicas sin perfiles y títulos de cadenas de compilación distintas. FireRed se usa como una regresión breve, no como objetivo ni contador de compatibilidad. | ZenF completa 600 cuadros desde el arranque: inicia una partida, vuelve dos veces al menú, reanuda, mueve el cursor, marca casillas y escribe SRAM con audio no silenciado. Un proceso nuevo, solo con ese guardado y sin ROM, eligió Continuar y recuperó el tablero: los 38 400 píxeles del cuadro de control coinciden. Apotris supera el arranque mixto y completa un primer cuadro en frío sin ROM. Una tercera variante de copia del marcador de guardado detiene el segundo cuadro; aún no es una prueba de juego. En FireRed, la ejecución en frío comprueba la navegación de Start y un Guardar normal tras confirmar: sus 14 secciones pasan la verificación de identificadores, contador y checksum y coinciden byte por byte con el recorrido del arnés. Un proceso nuevo, sin ROM ni punto de control, reabre ese archivo con Continuar y recupera el control en el mapa guardado. La entrada Abajo mueve al personaje de (10, 2) a (10, 3); con guardado pero sin esa entrada se queda en (10, 2), y sin guardado no entra al mapa. No se ha verificado toda la partida. Los resultados no equivalen a compatibilidad universal. |

Los eventos de objetos del mapa conservan cuatro campos de un byte
en registros de 24 bytes, a partir de un descriptor y lector comprobados.
Las pruebas rechazan una fila vecina, un campo fuera del contrato y
un catálogo que se solapa con otro tipo de evento.
La copia de un objeto normal reconstruye sus seis palabras tipadas
en dos ráfagas y conserva los avances de origen y destino. El índice
y el rango de destino se vuelven a verificar en las dos lecturas.
Los clones procedentes de otro mapa no se admiten por este contrato.
Las tablas Thumb por fase solo permiten los destinos comprobados para
iniciar, esperar y cerrar el estado. Una tabla vecina sirve para
confirmar el fin, no para admitir fases adicionales.
Un salto Thumb puede calcular con PC tanto el índice de una tabla de
medias palabras como el destino. La primera entrada de código acota la
tabla y un caso debe reiniciar el selector leído. Se cotejan nueve
destinos, sus registros y flags, y valores fuera de límite.
Una variante Thumb usa una base literal y una tabla de destinos pares.
Se conservan el salto por defecto y el modo Thumb de MOV PC; las
pruebas comparan todos los índices de dos tablas y sus límites.
Una tabla ARM separada del código conserva solo los índices que
demuestran el publicador de selección y el de reinicio. Se cotejan
nueve destinos en dos disposiciones y se rechazan huecos y accesos
desalineados. Armwrestler cruza el salto y avanza hasta dibujar
texto. Se comprueban las cadenas ASCII terminadas y su
fuente de 8×8 mediante lectores ARM independientes, comparando
los píxeles y los efectos en registros con el arnés con cartucho.
El catálogo de etiquetas comprueba el inicio, el límite y el avance
de la fila antes de cargar cada puntero. Armwrestler abre su menú
sin ROM y arranca la primera prueba de ALU: 24 cuadros y sus trazas
coinciden con el arnés JVM con cartucho. La segunda selección
todavía queda fuera de la tabla demostrada.
Otra variante conserva y limpia un campo de WRAM antes de un salto
acotado. El literal de esa zona solo se admite si coinciden la lectura,
la limpieza, el registro preservado y el inicializador llamado.
Se reconoce también el callback de expiración publicado por un
instalador de temporizador, cuando la ranura pertenece a una tabla IRQ
trasladada ya comprobada y coinciden el contador y el indicador de
expiración. El callback y sus escrituras se ejecutan sin sustitución.

Los pares de transición se leen en los dos sentidos solo cuando el
recorrido original acota el número de filas y los dos identificadores
de mapa de cada par existen en el catálogo comprobado.

## Comprobaciones sin cartucho por familia

La matriz de mGBA usa entradas sintéticas construidas por el arnés. Compara
la ejecución de Java sin ROM con mGBA de escritorio y, donde existe, con
un modelo independiente. Para repetirla con una compilación limpia de
mGBA 0.10.5 en la revisión `26b7884bc25a5933960f3cdcd98bac1ae14d42e2`:

```sh
bash tools/tests/check-detached-stock-mgba-smoke.sh --cpu /ruta/mgba /ruta/build
bash tools/tests/check-detached-stock-mgba-smoke.sh --ppu /ruta/mgba /ruta/build
bash tools/tests/check-detached-stock-mgba-smoke.sh --io /ruta/mgba /ruta/build /ruta/mgba_libretro.so
```

Usa una biblioteca libretro local de la misma revisión y sin BIOS
externa. `--extended` acepta los tres argumentos y corre las tres familias.
`bash factory/check-compiler-contract.sh` es una suite adicional de
estructura y emisión, no reemplaza la comparación con mGBA.

- **CPU:** saltos indirectos de código copiado a RAM con destinos o
  desplazamientos acotados, incluidas cargas vivas de tabla y cambios
  de estado ARM/Thumb.
- **Gráficos:** planos y prioridades por línea, ventanas, pendientes
  afines, combinación de sprites y cambios de página en mapa de bits.
  La activación de fondos a mitad de cuadro se verifica en modo 0
  (texto) y 3 (mapa de bits): se respeta el retraso de tres y dos
  líneas, respectivamente, y el apagado no cambia líneas ya dibujadas.
  La ruta de BG2 cambia por línea entre texto (modo 0) y mapa de
  bits (modo 5), en ambos sentidos, con referencias afines fijas,
  ambas páginas y escrituras ARM/Thumb visibles o en HBlank. La
  comparación no certifica todos los cambios de modo ni el
  comportamiento dentro de una línea.
- **Entrada/salida:** puerto desconectado, audio y DMA con datos
  sintéticos. Las pruebas de Timer0 de esta matriz verifican deltas
  concretos entre accesos; no certifican el conteo absoluto de ciclos.

Timer0 sigue abierto en la traducción normal: sin un corte de ejecución,
dos lecturas cercanas pueden observar el mismo contador. El
[arnés de observación optativa](java/tests/holdout/TIMER-COUNTER-RETIREMENT.md)
prueba deltas para trayectos acotados en ROM0 sin DMA ni IRQ activo,
incluidos saltos directos ARM/Thumb y llamadas ARM directas. Esas pruebas
no habilitan la corrección por defecto ni verifican el retorno indirecto,
la fase absoluta del contador o la entrega de interrupciones.

Por separado, `node tools/tests/detached-cascade-reload-lanes.js NUCLEO_LIBRETRO`
compara 240 secuencias de recarga en cascada con el temporizador anterior
detenido. Las escrituras completas y el contador activo coinciden. Tras
una escritura parcial y reinicio, 288 lecturas difieren: Java conserva
el otro byte de la recarga programada y mGBA toma ese byte del contador
activo. Es un diagnóstico de la diferencia con mGBA 0.10.5, no una
decisión sobre el hardware ni un cambio del runtime.



## Comprobación gráfica externa

Con la ROM pública y el `expected.png` de cada caso de
[NanoBoyAdvance hw-test (revisión fijada)](https://github.com/nba-emu/hw-test/tree/407514de4f11364ddde42ed6b7eb07e7e04e435d/ppu)
en archivos locales, ejecutar (requiere Pillow):

```sh
python3 tools/check-external-graphics.py directorio-con-roms \
  --bgx-reference bgx/expected.png --mosaic-reference sprite-hmosaic/expected.png
```

El arnés comprueba los archivos por hash, ejecuta exactamente doce cuadros
sin perfil de título ni ROM en ejecución y coteja los 38 400 píxeles con
la referencia del autor. Se puede seleccionar un solo caso pasando solo
su referencia. El mosaico horizontal de sprites coincide en todos los
píxeles. BGX completa los cuadros, pero difiere en 318 píxeles: tras la
primera línea, la raya aparece en la columna 0 en vez de la 129. Es una
regresión conocida, no una prueba aprobada de temporización. El runtime
aplica la ráfaga DMA durante HBlank como un solo paso, mientras este caso
depende de la posición de la ráfaga cuando comienza la siguiente línea.
El comando devuelve un error si uno de los casos ejecutados discrepa.

## Contratos adicionales de recursos

El contrato de filtros delta de BIOS (SWI 0x16, 0x17 y 0x18) ejecuta
instrucciones ARM y Thumb traducidas que reciben fuentes creadas en WRAM.
Coteja el resultado, el entorno del destino y los registros con un
oráculo independiente, ya sin el cartucho sintético. Verifica 24 casos
de salida y 20 rechazos sin modificar los parámetros ni el destino.
La matriz no requiere un emulador externo. Para cotejar también los
24 casos válidos con el BIOS emulado de mGBA, se puede pasar la ruta
de un núcleo libretro confiable como argumento a
`node tools/tests/dynamic-bios-delta-differential.js`.
Para exigir coincidencia también en los punteros y no depender de
libretro, `bash tools/tests/check-bios-delta-mgba.sh FUENTES_MGBA BUILD_MGBA`
usa una compilación estática de mGBA 0.10.5 para ejecutar las dos matrices.
No certifica temporización de hardware ni la admisión estática de
recursos equivalentes cuando la fuente procede de la ROM.

La prueba complementaria `tools/tests/static-bios-delta-differential.js`
comprueba precisamente fuentes de ROM con procedencia demostrada usando
`--bios-visual --audit`: incluye Diff8Wram de un byte y Diff16 con
destino alineado en WRAM. No amplía el acceso a direcciones ambiguas,
reservadas o fuera del rango. Con el núcleo mGBA opcional, la prueba
exige coincidencia de bytes, guardas y punteros para sus casos válidos.

Huffman dinámico (0x13) conserva las palabras de salida completas al
releer el flujo en el mismo banco WRAM físico, también entre sus espejos, sin cambiar una palabra
ya cargada. La escritura permanece provisional hasta validar todo el
recurso. No se admite sobrescribir el árbol ni se extiende la regla a
alias VRAM ni al cruzar un límite de ventana espejada o la reserva BIOS de
IWRAM. Los punteros de salida conservan la vista virtual del invitado. La matriz `tools/tests/detached-bios-huffman-wram-alias.js`
recorre ARM/Thumb, símbolos de cuatro u ocho bits y seis distancias en
cada banco. Incluye un árbol de tres niveles con códigos de longitudes
distintas, nodos impares y escrituras tanto antes como después del flujo.
Al pasar el ejecutable de
`tools/tests/huffman-wram-alias-mgba-oracle.c` (mGBA nativo 0.10.5),
coteja salidas, guardas y registros en 352 casos (264 entre espejos y 160
con el árbol de tres niveles). El modelo anterior sin realimentación
discrepaba en 40 de los 88 casos canónicos. No acredita temporización de
hardware.


La fábrica coteja la lista cerrada de salidas Java con los archivos
declarados por cada emisor. También verifica que las clases de recursos
solo puedan emitirse al traducir sin cartucho y que no se acepten nombres
arbitrarios ni sobreescrituras. La equivalencia del compilador no implica
haber generado o instalado un APK.
El chequeo opcional `factory/check-rhino-syntax.sh babel.js rhino.jar`
ejecuta la preparación de fuentes y analiza con el mismo motor y modo
de la fábrica todos los módulos empaquetados. Cubre, entre otras
variantes, las funciones flecha con parámetros de longitud variable.
Para comparar también la ejecución real del compilador, usar
`factory/check-rhino-emitter.sh dependencias apksigner.jar entrada.gba máximo`.
Empaqueta temporalmente las fuentes del compilador, ejecuta la fábrica
Rhino y Node con perfil vacío, y exige que todos los archivos generados
coincidan byte por byte. No compila ni instala un APK.

Para una matriz larga, ejecutar en una copia congelada:
`bash tools/run-coverage-locked.sh --full /ruta/fuera/del/árbol/resultado.json`.
Si se interrumpe, repetir el mismo comando con `--resume`. Se vuelven a
correr solo las pruebas pendientes o interrumpidas. El diario no se
reutiliza si cambian las fuentes, las versiones de herramientas
comprobadas o el modo. El bloqueo evita dos escritores concurrentes.

Las tablas de punteros a texto copiadas a la pila se siguen por el
flujo alcanzable cuando su dirección se conserva lejos de la copia.
La prueba no confunde un grupo de literales saltado con instrucciones,
y admite una última copia múltiple de menos registros si conserva
los mismos orígenes, destinos y actualización en ambos lados.
Las tablas de opciones del menú mantienen separados el texto y la
función que se llama. La lista real de opciones acota sus filas, y
se verifican por separado el consumidor de texto y el de funciones.
Las lecturas que no correspondan al campo y fila demostrados no se traducen.
Las ventanas creadas bajo demanda admiten una plantilla aislada cuando
la inicialización, el ID guardado en RAM y el renderizador coinciden.
No se exponen las plantillas contiguas.
Los bordes 4 bpp exportan solo los mosaicos seleccionados por la primera
fila, una fila interior y la última fila del bucle comprobado. El relleno
usa CpuSet de ocho palabras y solo se admite si la llamada, los índices
y el destino calculado corresponden al búfer vigente. Se prueban dos
diseños y se conservan las lecturas estrictas para las demás llamadas.
Los tres índices de la paleta de texto de ayuda solo se admiten si
el envoltorio los pasa por la ranura comprobada de la pila y el
renderizador usa las tres lecturas en campos de cuatro bits.
Los adaptadores Thumb de texto también pueden dividir su prólogo al
guardar un registro alto mediante LR. Se exige la restauración inversa
en una ruta alcanzable; los bytes saltados no aportan evidencia.
Los diálogos encadenados pueden publicar nuevas funciones en dos
ranuras diferenciadas. Se prueban la escritura original, el estado
ocupado y la lectura desde el despachador. Las ventanas que publican un
ID directamente comprueban que los dos dibujantes lo vuelvan a cargar.
También se acotan el índice de una tabla de nombres y las paletas
del resumen, tanto con posición de texto constante como en registro.
Para un cuadro de confirmación, dos adaptadores verificados pueden
compartir una plantilla y diferir solo en la selección inicial. Se
prueban ambas variantes sin exponer el descriptor contiguo.
Un diálogo también puede encadenar mensajes de estado y sus callbacks.
Se confirman las ramas ejecutables y los argumentos antes de reconocer
un sucesor; el programa conserva las publicaciones y las decisiones.
La tarjeta de continuación puede compartir una paleta entre dos
lectores de texto. Se verifica el registro que conserva la paleta y
los argumentos independientes de cada pintor.
El mismo contrato admite otra forma de pasar la paleta, sufijos
terminados vacíos y dos filas de decoración validadas por su
consumidor común. Las pruebas excluyen los bytes posteriores al
terminador, los registros contiguos y las llamadas no relacionadas.
La reapertura del mapa copia su encabezado verificado por una segunda
ruta que conserva otro registro del grupo. Se comprueban las siete
palabras, los dos avances de puntero y la resolución del diseño vivo.
El cargador combinado reconoce las dos mitades del conjunto de mosaicos
y sus paletas cuando comparten el encabezado y los lectores comprobados.
La inicialización de un registro con dos mosaicos 4 bpp conserva sus
copias de 32 bytes y los avances del bloque ARM trasladado. Se cotejan
dos disposiciones con el arnés respaldado por ROM y se rechazan enlaces,
índices, reservas y datos que no corresponden al par demostrado.
Las copias parciales BGR555 preservan tres colores por fila, tanto
desde una serie de paletas hasta un registro de trabajo como desde
una paleta hasta tres ranuras OBJ. No trasladan los bytes de relleno y
coexisten con los mosaicos que usan el mismo lector ARM trasladado.
Las cargas 4 bpp directas a VRAM mantienen el orden original, incluso
si una escritura posterior sobrescribe mosaicos previos. Los límites,
la alineación del destino y el sitio de llamada se verifican para
cada transferencia; la lectura general de cartucho sigue cerrada.
Las cargas por tabla deducen el número de mosaicos del rango de
destino. Se ejercitan dos tamaños, seis y ocho, y se cotejan el
orden, el avance de los punteros y las escrituras vecinas.
Una carga grande comprueba también el borrado del mosaico reservado
y los límites del atlas. Se comparan cargas de 40 y 124 mosaicos con
la ejecución original; no se generaliza a copias arbitrarias.
La creación del sprite restaurado admite dos ubicaciones temporales
del descriptor de imagen. Cada escritor se verifica por separado y
se exigen el tamaño, la tupla de recursos y el tiempo de vida en pila.
Las conversiones entre el identificador de un actor y sus flags
reconstruyen solo los pares que ambos lectores usan. La prueba
comprueba las dos direcciones, el modo que escribe el publicador
y la lectura original fuera de la columna permitida.

Una cadena ASCII corta que inicializa un campo de un objeto reservado
se traduce solo cuando se prueban el asignador, la longitud y el campo.
Las guardas vuelven a comprobar el tamaño del bloque reservado y
no admiten un destino desalineado ni una escritura parcial.
Una inicialización de cuatro palabras escalares uniformes también
requiere la reserva comprobada, el campo vivo y la secuencia de
copia original. Se verifica el avance de punteros, la palabra final
y el rechazo de valores mixtos o reservas ajenas.
Otra variante copia un marcador ASCII a un campo inicializado a cero
y conserva el puntero reservado al leer su terminador en otro registro.
La comprobación excluye destinos por fuera de la reserva y no vuelve
legibles los bytes vecinos.

Las rutinas de carga y guardado gestionado de SRAM de 32 KiB de
[agb](https://agbrs.dev/book/articles/saving) traducen su descriptor
de geometría y las tres operaciones verificadas de su tabla de
funciones. No se abre la tabla completa ni se infiere otro medio de
guardado a partir de bytes parecidos.

Dos consumidores de coordenadas OBJ pueden compartir una tabla acotada:
se verifica que usen el mismo constructor y un descriptor demostrado,
y se prueba el rechazo del índice que sigue a la última fila.

Los selectores compactos de mosaico conservan el índice y sus bits de
atributos si un salto acotado y el renderizador confirman su uso.
Se prueban cuatro entradas, límites fuera del rango y dos combinaciones
de atributos. Un descriptor pequeño conservado en un marco grande
requiere además que el selector activo apunte a su misma tabla; se
verifican longitud, puntero, etiqueta y la copia exacta del mosaico.
También se traducen atlas más largos si la llamada entrega por
separado el descriptor y el índice. Se requiere que la tabla ordinal
sea contigua a los mosaicos y que su recuento coincida con los bytes
del recurso. Se prueban dos formas de entrega y el último índice.
Cuando una comparación selecciona dos desplazamientos constantes
antes de una llamada de dibujo, ambos pueden llegar al mismo lector de
índices, incluso tras guardar el puntero en la pila. Se comprueba cada
arista del salto, y en ejecución solo se admiten los desplazamientos
demostrados y alineados dentro del atlas.

Las reservas y liberaciones de mosaicos OBJ reconstruyen el tamaño de
las 12 combinaciones válidas de forma y tamaño en 4 bpp cuando el
consumidor y su tabla concuerdan. Se verifican tres formas de llamada,
los límites del índice y la lectura normal si la base real está en RAM.

Una sonda trasladada a RAM puede detectar un cartucho de solo lectura
comprobado. Se reconstruye el salto de arranque solo en las lecturas
de la comparación, no se ofrece lectura general de cabecera o ROM.
Se comprueba que se conserve la máscara de interrupciones y se
invaliden las instrucciones si se modifica la RAM. Las respuestas de
cartuchos Flash reprogramables siguen sin modelar. Una búsqueda
reconocida de guardados adicionales en el extremo del cartucho conserva
el valor comprobado de una zona borrada y el valor del bus fuera de la
ROM. No concede lecturas generales ni sustituye un guardado activo.
Una sonda adicional comprueba que el cartucho ordinario no cambió al
intentar modificar su modo. Solo se traduce una lectura comprobada
en ese cartucho inmutable; un flashcart activo permanece fuera de
alcance. Se cotejan estado, registros, bus de entrada/salida y flags.
La búsqueda inicial de un archivo GBFS reconoce su bucle Thumb de
paso fijo, conserva el primer resultado válido y el estado de salida,
y rechaza el primer encabezado si es inválido. Se prueban coincidencia,
ausencia y encabezado malformado. El avance estático de la búsqueda
no conserva su tiempo por ciclo. En directorios pequeños y ordenados,
una consulta Thumb comprobada por nombre conserva la copia de la
clave y la búsqueda binaria. Se prueban dos ubicaciones y coincidencias
exactas, ausentes y por prefijo (estas últimas no son coincidencias).
El puntero del miembro puede devolverse sin exponer sus datos al bus;
el uso de esos datos todavía requiere contratos de recurso separados.
Por ejemplo, un catálogo de efectos ligado al banco Maxmod declara tres
grupos de identificadores. La versión verificada valida extensiones,
recuentos y referencias contra el banco asociado antes de devolver el
marcador y los recuentos en sus lectores exactos. Las listas conservan
las copias por pares, la última entrada impar y la ruta escalar, además
de la reserva de memoria original. Se comparan memoria, punteros y flags
con el arnés respaldado por ROM, sin traducir aún el audio Maxmod.
Dos lecturas ligadas a la cabecera Maxmod devuelven únicamente las
cantidades de muestras y módulos. Exigen la referencia al miembro y la
inicialización original del objeto en RAM; no entregan sus datos de audio.
La copia de la tabla canónica de pares decimales se deriva de los
dígitos, no de una ventana de ROM. Se verifica el llamador, la pila y
el bloque ARM trasladado. El código conserva la copia por ráfaga,
palabras y el cero final, sin autorizar otras copias del cartucho.
La misma rutina puede servir a un marcador de guardado ya clasificado.
Cada llamador conserva su propia condición en las cargas compartidas;
las pruebas ejercen ambos recursos con un solo bloque trasladado.

Las lecturas de escalares ARM también conservan una dirección probada
cuando se guarda y recupera de la pila. Se prueban desplazamientos
positivos y negativos, y se invalida la prueba si el marco cambia o
si se sobrescribe la ranura.

Las llamadas BIOS directas y a través de envoltorios conservan sus
argumentos cuando el programa mueve un puntero por un registro temporal
o calcula la dirección de destino. El análisis exige un literal
demostrable y conserva los controles de solapamiento, tamaño y RAM.
Se prueban LZ77, RLE, BitUnPack y el relleno de CpuFastSet. También se
verifican LZ77, RLE y relleno a la RAM interna, al borde de la zona
reservada de pila/vectores y sin aceptar espejos.

Las tablas de reproductores de audio se reconocen cuando la cantidad
sale de un inmediato, pasa por registros temporales o se normaliza a
16 bits antes del bucle. Las pruebas comprueban cada descriptor,
las pistas inicializadas y las funciones del mezclador. También se
verifican en Java las tablas de tamaño y paso fijo compartidas por dos
versiones del mezclador en RAM. Estas pruebas no certifican
la reproducción de una canción completa. El mezclador ARM trasladado
también admite pares de muestras PCM con signo cuando el descriptor,
los dos caminos de llamada y el bucle de mezcla concuerdan. Las pruebas
comparan cada par, incluidas muestras negativas, y rechazan direcciones,
longitudes o descriptores ajenos. El reconocimiento de una plantilla
de secuencia se ancla en el inicializador y su consumidor, no en una
distancia exacta: admite preparación recta acotada y ambos órdenes de
cargar origen/destino. Prueba los 13 campos y los límites de la copia.
El análisis de pistas MP2K preserva un tramo compartido si las
interpretaciones coinciden en los límites y tipos de argumento. Si un
mismo byte es un comando para una pista y un argumento para otra,
se señala el conflicto y se excluyen esas pistas, no las independientes.

Las transferencias de paletas RGB15 a dos búferes conservan la paleta
y su tamaño cuando ambos pasan por registros temporales, o cuando la
longitud se calcula antes de cargar la dirección. Se verifican los bits
de los colores, el tamaño y la región de destino, no un juego concreto.
Las copias RGB15 desenrolladas también admiten los registros de índice
y límite intercambiados en marcos grandes; se verifican los 16 accesos
por fila y se vuelven a comprobar la longitud y el destino en ejecución.

Fuentes de referencia para las pruebas: [resumen de instrucciones de Arm](https://developer.arm.com/documentation/dui0204/h/arm-and-thumb-instructions/instruction-summary),
[intercambio de modos en ARMv4T](https://developer.arm.com/community/arm-community-blogs/b/architectures-and-processors-blog/posts/branch-and-call-sequences-explained),
[manual ARM7TDMI, registros de estado](https://documentation-service.arm.com/static/5f4786a179ff4c392c0ff819#page=60),
[BIOS GBA, rutinas angulares](https://github.com/camthesaxman/gba_bios/blob/master/asm/bios.s#L443-L564),
[manual de programación AGB, temporizadores, DMA e interrupciones](https://mutantstargoat.com/~nuclear/tmp/gba_prog_manual.pdf),
y [manual de programación AGB, recursos OBJ](https://www.manuallib.com/download/2023-10-17/AGB%20Programming%20Manual.pdf#page=61).

## Cambios de mapa sin ROM en ejecución

El traductor conserva el destino explícito y las coordenadas solo si el
cargador original y los límites del mapa los respaldan. Las pruebas
reubican las tablas, alteran los testigos y rechazan saltos ambiguos.
También verifican la espera, liberación de actores y término con el
planificador original, sin reanudarlo artificialmente.

`node tools/map-asset-admission-audit.js juego.gba` enumera qué partes de
cada mapa puede reconstruir el análisis estático, como cabecera, rejilla,
dos conjuntos de mosaicos, paletas y eventos. Los gráficos crudos sin
verificación se señalan por separado. La lista no confirma que el
cargador haya ejecutado todas las rutas ni que se dibuje el mapa.

En la regresión privada de FireRed, la traducción Java sin ROM en
ejecución cambió al laboratorio en el cuadro 6500. Apareció el interior
en el 6509, terminó el fundido en el 6523 y el jugador quedó frente a
Oak. La corrida en frío y la reanudada coincidieron píxel por píxel en
los 26 cuadros del tramo nuevo. Una corrida posterior confirmó al
jugador frente a Oak en el cuadro 6765. También verificó que el arnés
muestra el nombre guardado, espera una pulsación para cerrar el primer
diálogo y permite avanzar todas las páginas del siguiente hasta el
cuadro 9212. El diálogo final y el retorno del movimiento se verificaron
en frío hasta el cuadro 10100. Otra corrida fría dibujó el retrato de
Bulbasaur y su menú de confirmación (F10700), sin responder. En ramas
reanudadas separadas, No devolvió el control y conservó el equipo vacío;
Sí retiró el objeto y abrió el diálogo de entrega. Una prueba reanudada
posterior confirmó que la rutina original añadió el inicial al equipo
y que la suma de comprobación de su registro era válida.
Un arranque en frío con una copia del guardado también confirmó la
entrega y conservó el guardado original; esa prueba se detuvo después
del premio, en F11324. Una prueba reanudada posterior dibujó completo
el mensaje de entrega y pasó la espera de la fanfarria sin otra pulsación.
El menú original de apodo recibió No; el rival caminó, mostró su primer
diálogo y retiró su Poké Ball por la rutina nativa. El mensaje de que
recibió su inicial se dibuja completo. La cuenta regresiva nativa
termina, el guion devuelve el control y una prueba de Izquierda, frente
a otra sin botones desde el mismo estado, confirma un paso del jugador.
No se ha verificado todavía el primer combate ni un guardado después
de recibir al inicial. Son pruebas del arnés JVM sin cargar la ROM,
no de un dispositivo Android.

Una ruta independiente arrancó sin batería ni estado, completó el prólogo,
entró al dormitorio y distinguió un movimiento frente al control sin
botones. Guardar desde el menú normal escribió una generación completa.
Un proceso nuevo cargó solamente esa batería, mostró Continuar, restauró
la posición y permitió moverse. El control sin batería fue a partida
nueva. Un segundo Guardar conservó la generación anterior; otro
arranque con esa batería restauró la posición más reciente. No se
modificó el guardado original.

## Mezcla de Direct Sound

`bash java/check-direct-sound-gain.sh` verifica 24 combinaciones
sintéticas, tanto en la ruta por temporizador como en la mezcla con
PSG. Usa dos canales independientes, ambos niveles de ganancia y
salidas izquierda, derecha, ambas y silenciadas. La salida mono es
el promedio de ambos lados, no su suma. La prueba no exige la misma
amplitud absoluta entre motores; admite un núcleo mGBA opcional para
comparar la ganancia relativa y el aislamiento estéreo. El resultado
actual es JVM, no una prueba de Android. Una prueba adicional verifica
el recorte por lado con sesgos DAC asimétricos y la retención de
muestras cuando los temporizadores A/B tienen frecuencias distintas.

## Cómo comprobarlo

`node tools/coverage-suite.js --availability` indica qué pruebas están
presentes en el checkout y señala las fuentes faltantes. La disponibilidad
no cuenta como una prueba ejecutada. Si falta una fuente registrada, el
plan y la suite completa no dan un resultado parcial por completado.


```sh
node tools/coverage-suite.js --plan
node tools/coverage-suite.js --full /tmp/gba2apk-coverage.json
bash java/check-psr-vectors.sh
bash java/check-dma-arm-stm.sh
bash java/check-forced-resource-variants.sh
bash java/check-object-palette-variants.sh
bash java/check-bios-angles.sh
bash java/check-bios-reset.sh
bash java/check-bios-low-power.sh
bash java/check-timer-registers.sh
bash java/check-timed-dma.sh
bash java/check-bounded-scalar-fields.sh
bash java/check-string-pointer-copies.sh
bash java/check-scoped-string-copies.sh
bash java/check-string-consumer-literals.sh
bash java/check-tagged-slice-descriptors.sh
bash java/check-paired-tile-layout-tables.sh
bash java/check-tile-upload-dimensions.sh
bash java/check-packed-slice-tiles.sh
bash java/check-computed-bucket-vtables.sh
bash java/check-paired-fifo-offsets.sh
bash java/check-partial-crt-code-islands.sh
bash java/check-crt-reentrancy.sh
```

Usa un nombre de salida nuevo para cada auditoría. Mientras corre queda
un archivo `resultado.json.progress.json` con las pruebas terminadas,
la activa y las pendientes. Si se interrumpe no es un resultado final.
Al terminar aparece `resultado.json` y se retira el archivo de avance.
Conserva la revisión de Git y los motivos de rechazo. En la salida
de `--audit`, `coverage.biosCalls` distingue llamadas SWI emitidas por
ISA, sitios alcanzables en el grafo estático y servicios sin respaldo
general en Java. No cuenta el relleno ARM con condición NV como una
llamada, y separa los valores fuera de la tabla BIOS oficial. El sufijo
largo de cartucho rellenado con FF se excluye del descubrimiento de
código, no del análisis de datos. Las entradas descartadas se reportan
en `codeDiscovery`. No confunde la presencia del respaldo con la fidelidad
de la rutina ni con haber ejecutado la llamada. No cuentes como
cobertura código que el análisis solo vio como candidato. Para una ROM
externa, comprueba por separado el arranque con perfil vacío, qué recursos
se tradujeron, el estado forzado y qué sigue abierto. Para recursos de
terceros, usa solo copias autorizadas y no subas ROMs, partidas ni
artefactos privados derivados al repositorio.

### Cruces de texto y afín por línea

El arnés optativo `check-text-affine-crossing-mgba.sh` compara 128 cuadros
sintéticos de cruce modo 0↔2 contra mGBA 0.10.5 y Java sin cartucho. Dos
fondos (BG2/BG3) permanecen activos mientras cambia el modo. Comprueba
prioridad, el fondo que aparece por píxeles transparentes, referencia afín
horizontal negativa, desborde con y sin wrap, y escrituras ARM/Thumb en
visible o HBlank. No mide eventos dentro de una sola línea ni introduce
código de juego o cambios en la temporización.

### Límite de caracteres del fondo de texto

`check-text-character-aperture-mgba.sh` comprueba el límite de 64 KiB
para los píxeles de un carácter de BG de texto. Cada cuadro alterna
caracteres inmediatamente a ambos lados del límite, con colores señuelo
en el principio de BG y el principio de OBJ. La prueba cubre los cuatro BG,
4 y 8 bpp, las cuatro combinaciones de inversión y un cambio de base
por escritura ARM/Thumb durante visible u HBlank. El oráculo compara
512 cuadros (19 660 800 píxeles por motor) en modo 0 con desplazamiento
horizontal alineado y sin ventanas. No cambia la selección de mapas de
pantalla, el bus de VRAM, OBJ ni los fondos afines.

### Límite de mapas de fondo afín

A diferencia de los píxeles de caracteres de texto, un mapa afín
puede continuar por encima de 64 KiB en la VRAM física. La base más
alta y un mapa de tamaño máximo terminan en 0x137ff. El arnés
`check-affine-map-aperture-mgba.sh` usa colores distintos en los
dos lados del límite y en la dirección falsa que resulta al reducir
el índice a 16 bits. Compara 192 cuadros (7 372 800 píxeles por motor)
contra mGBA 0.10.5 y un modelo independiente, en modos 1 y 2, BG2/BG3,
mapas de 512 o 1024 píxeles, dos ubicaciones de código y escrituras
ARM/Thumb de la base activa o inactiva durante visible y HBlank.
El baseline con máscara discrepa en los 96 casos del fondo activo.
No mide el acceso físico en hardware ni modifica OBJ, el bus o mapas
de texto.
