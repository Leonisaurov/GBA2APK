# GBA2APK: traducción anticipada a Java

Este backend comparte el analizador ARM/Thumb con GBA2APK, pero genera clases
Java para cada ROM. La app usa DEX, no JNI, NDK, bibliotecas `.so` ni un
emulador instalado. No lee y decodifica instrucciones GBA en ejecución:
el programa generado despacha por dirección y estado ARM/Thumb. El hardware
GBA sí se reproduce en Java para que el juego pueda usar sus registros
y recursos originales. No convierte mapas o sprites en widgets Android.

## Probar sin emuladores

En Linux, con Bash, Node.js 18+ y un JDK con compilador:

```sh
bash java/test.sh cuadro.ppm
bash java/test.sh --rom juego.gba tools/profile-empty.json 12 cuadro.ppm
```

La demo genera una ROM original con código ARM/Thumb. La JVM verifica que
la ROM escribe su propia imagen, mueve un marcador con la cruceta y cambia
su color con A. Derecha+A simultáneos, liberación individual, cancelación
táctil y Start están cubiertos junto con pruebas de BIOS, DMA, audio PCM y
guardado. La demo no incluye una ROM comercial. El argumento opcional PPM
guarda el cuadro.

Para una entrada no traducida, el harness imprime PC, ARM/Thumb y las últimas
direcciones. Una interfaz experimental repite la compilación con las
direcciones ROM observadas en ejecución **sin añadir un intérprete**:

```sh
node java/learn-profile.js juego.gba tools/profile-empty.json observado.json 4 8
bash java/test.sh --rom juego.gba observado.json 12
```

Para IWRAM, el aprendiz acepta una coincidencia única de bytes de la ROM
que el juego haya copiado y la registra en el perfil. Si el código se
descomprimió, cambió o no coincide, se detiene para no adivinar.
`GBA2APK_KEYS=0:008,1:000` permite reproducir una secuencia de botones
(START en el cuadro cero, liberado en el uno). La secuencia usa los mismos
controles táctiles que la vista de Android. `GBA2APK_CAPTURE_DIR` guarda
cuadros PPM, `GBA2APK_CAPTURE_INTERVAL` fija la frecuencia y
`GBA2APK_CAPTURE_FROM` omite archivos anteriores a un cuadro (numerado
desde uno), sin omitir ejecución, entradas, traza o comprobaciones. El
inicio seleccionado y el último cuadro siempre se capturan.
`GBA2APK_COVERAGE_FILE` registra entradas de bloques ejecutadas también
sin ROM. El bit inferior de cada entrada indica Thumb; no es una traza
de todas las instrucciones ni de cada hardware accedido.
`GBA2APK_WRITE_SAVE` y `GBA2APK_LOAD_SAVE` escriben y leen guardados
de cartucho entre procesos. `GBA2APK_SNAPSHOT_DIR` y `GBA2APK_RESUME`
son sólo para iterar en la JVM, no para los juegos Android ni para
verificar un arranque desde cero. Conserva estos archivos en privado: un
punto de control contiene memoria viva y puede incluir datos del juego.
Por ejemplo, guarda los cuadros exactos 490 y 530 y retoma después del segundo:

```sh
GBA2APK_SNAPSHOT_DIR="$PWD/estados-privados" GBA2APK_SNAPSHOT_FRAMES=490,530 \
  bash java/probe-detached.sh juego.gba salida-fria 540 perfil.json
GBA2APK_RESUME="$PWD/estados-privados/frame-530.state" \
  bash java/probe-detached.sh juego.gba salida-resumida 900 perfil.json
```

Pasa el mismo guion `GBA2APK_KEYS` en las dos ejecuciones si la prueba usa
botones. El archivo guarda el cuadro ya completado: el primer cuadro que
se ejecuta al reanudar es el siguiente. Los estados del formato anterior
no se aceptan. `bash java/test-checkpoint.sh` compara dos reanudaciones
exactas con un arranque frío sobre una ROM sintética, sin FireRed ni ROM
en ejecución. Un informe sin excepciones no demuestra que se haya
recorrido todo el juego.

La auditoría de `probe-detached.sh` separa los sitios de instrucciones
ARM y Thumb, las aristas directas o indirectas que faltan, los modelos
de recursos reconocidos y las estructuras de arranque o memoria.
`profileInputs` indica qué aportó un perfil manual. Los sitios cubiertos
son los alcanzables en el grafo estático auditado; los modelos reconocidos
no prueban que se hayan usado en ejecución. El resultado de una ROM no
certifica a las demás.

## Crear el APK Java

Exporta `JAVA_HOME` (JDK) y `ANDROID_HOME` (Android SDK Platform +
Build Tools). En Linux:

```sh
bash java/build-apk.sh --demo demo.apk
bash java/build-apk.sh juego.gba mi-juego.apk tools/profile-empty.json
```

Si hay un perfil del juego, pásalo en el tercer argumento. Para una ROM de
prueba larga se puede ampliar el límite estático con `RECOMP_BLOCKS`.
El APK se firma con una clave de depuración. Guarda localmente por hash
de ROM; el hash impide combinar clases generadas para una ROM con otra.
La app incluye el contenido de la ROM como datos y no pide acceso a red.
Usa y comparte solo ROMs que tengas permiso de empaquetar.

## Límites

Esta implementación todavía no cubre todos los saltos calculados ni todo el
código copiado a RAM. El tiempo de CPU se estima por bloques. Faltan
servicios BIOS, partes del mezclador/APU, EEPROM y efectos finos de PPU.
El harness JVM prueba la misma
implementación Java que se empaqueta, pero no ejecuta el sistema Android.

### Regresión con ROMs públicas independientes

`bash java/check-public.sh /ruta/a/las/roms` comprueba hashes y ejecuta
`arm.gba`, `thumb.gba` y `memory.gba` de
[jsmolka/gba-tests](https://github.com/jsmolka/gba-tests). Se espera el
bucle final y un código de prueba igual a cero en el registro que usa cada
ROM. Los dos perfiles con destinos observados no incluyen las ROMs.
Este conjunto sigue sin certificar vídeo, sonido, BIOS o un juego completo.

### Juegos externos: estado medido

Con FireRed en inglés, revisión 1 (SHA-256 del perfil específico en
`factory/build.sh`), se verificaron en la JVM la portada, la creación de
partida, la entrada de nombres, el movimiento en la habitación, audio PCM
y el menú de guardado. En una JVM nueva, el juego reconoció el Flash de
128 KiB, ofreció «Continue» y volvió al mismo jugador y a la misma
posición de Pueblo Paleta. No se recorrió toda la aventura.

Con la ROM pública de [Snek GBA](https://github.com/LeonarthCG/Snek-GBA)
(SHA-256 `953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140`),
el perfil incluido renderizó la pantalla con «Press Start» y ejecutó
60 cuadros sin excepción. Reproducible en JVM:

```sh
RECOMP_BLOCKS=10000 GBA2APK_KEYS=12:008,13:000,30:010,42:000 \
  bash java/test.sh --rom snek.gba java/tests/profiles/snek.json 60 snek.ppm
```

No da por verificada una partida completa. Con Celeste Classic v1.2,
el aprendiz encontró y recompiló una rutina de interrupción presente en
la ROM y copiada a IWRAM; después se detuvo en otra rutina de RAM para la
que no hubo coincidencia. El perfil incluido es parcial y no es jugable.

Si quieres ver el Java generado sin construir un APK:

```sh
node tools/recompiler.js juego.gba 10000 --profile tools/profile-empty.json --java-dir salida-java
```

### Prueba de partida en Snek

`bash java/check-snek.sh snek.gba` usa el perfil incluido y los mismos
controles de la app: pulsa START, espera cuatro segmentos, pulsa ARRIBA
y comprueba que la cabeza se mueve una casilla hacia arriba y cambia el
cuadro. No usa emulador. El test cubre ese primer movimiento, no una
partida completa ni la reproducción fiel del audio.

### Regresión de guardado

`bash java/check-saves.sh /ruta/a/las/roms` verifica las ROMs públicas
`flash128.gba`, `flash64.gba` y `sram.gba` de jsmolka. Comprueba el PC
terminal y el código de prueba, no solo un cuadro sin errores. La prueba
Flash de 128 KiB comprueba borrado de chip/sector y bancos independientes.
No reemplaza la prueba con una partida o un guardado real de FireRed.

### Auditoría estructural de recursos

Añade `--resource-audit informe.json` a la invocación de `tools/recompiler.js`.
El informe enumera candidatos de inicialización CRT y catálogos de efectos
validados por su esquema. No afirma que todos los candidatos sean alcanzables
ni los incorpora al APK; tampoco declara que el juego sea jugable. El destino
del informe debe ser un archivo nuevo.

Con `--typed-crt` y `--no-cartridge`, el compilador puede materializar bancos CRT
de esta familia solo cuando todas las filas de la tabla cierran y cada palabra
del banco tiene un tipo demostrado o es un cero comprobado. Verifica la fila,
origen, destino y control al ejecutarse. Una fila desconocida deja el banco
sin traducir; el modo no completa por sí solo títulos como Apotris.
`bash java/check-typed-crt.sh` elimina el GBA sintético antes de ejecutar su Java.

`--audit informe.json` registra el grafo estático emitido desde la entrada:
destinos faltantes, saltos indirectos, retornos y el límite de bloques. No
cuenta semillas probables como rutas demostradas ni certifica una partida.

### Listas de registros sin cartucho

`bash java/check-record-cursor.sh` prueba la traducción de tablas ARM
reconocidas por su lector, sin perfiles. Busca una cabecera con contador y
un lazo que lea filas de ancho fijo mediante `LDMIA`, actualice el cursor y
descuente una fila por vuelta. La dirección de la tabla puede provenir de
un literal o de una secuencia `MOV` / `ORR` verificada. La traducción genera escrituras de campos
para ese consumidor, no un lector general de ROM. Cada llamada verifica
que el cursor y las filas restantes concuerden; otras formas de lectura no
se declaran compatibles. La salida del compilador se puede inspeccionar
con `--no-cartridge --record-cursors --audit reporte.json`.

El lazo también puede guardar cursor y contador alrededor de llamadas.
`bash java/check-record-cursor-holdout.sh /ruta/a/fuzzarm` comprueba 10 000
filas de cada una de las dos ROMs públicas fijadas de DenSinH/FuzzARM.
Compara los campos completos, no certifica que arranquen ni que ejecuten
su propia batería de instrucciones hasta el final.

`bash java/check-mono-glyph.sh` verifica pintores ARM con fuentes de 8×8
y un bit por píxel. La regla comprueba el bucle de filas, los pares de
píxeles y el acceso a VRAM, y reconstruye los glifos de la tabla contigua.
El código generado solo lee el glifo ASCII (0x20–0x7f) y la fila esperados
en ese punto; una dirección o un índice diferente se rechaza.

`bash java/check-local-arm-dispatch.sh` comprueba saltos ARM con tablas de
destinos contiguas al `BX`. El conversor verifica el cálculo de dirección
y la frontera de la tabla, traduce los destinos ARM o Thumb y comprueba el
selector al ejecutar. También reconoce selectores agrupados con huecos
reservados y continuaciones ARM determinadas para variantes Thumb sin rama
intermedia. No agrega un lector de punteros de cartucho.

La misma prueba incluye impresores de longitud fija cuando texto y longitud
se conocen por las instrucciones del llamante. Solo se convierten mensajes
ASCII y la lectura verifica conjuntamente el cursor y los caracteres que
quedan. Otros textos no se suponen disponibles.

`bash java/check-fuzzarm-terminal.sh /ruta/a/fuzzarm [mgba_libretro.so]`
ejecuta los dos binarios del autor sin ROM en la JVM hasta el bucle final y
comprueba 10 000 casos por binario y un registro de fallos vacío. Con un
núcleo mGBA disponible también compara todos los píxeles finales con una
referencia independiente. `--extended` añade otras tres ROMs del autor
con pruebas ARM, Thumb y mixtas. La verificación no implica equivalencia de
tiempos, pruebas en teléfono ni compatibilidad con otras ROMs.

### Audio PSG: cuadrados, ruido y Wave RAM

`bash java/check-psg-square.sh [mgba_libretro.so]` prueba tonos sostenidos,
cuatro ciclos de trabajo, decaimiento, expiración de longitud, apagado y
barrido del primer canal. Con mGBA compara frecuencia, envolvente y cambio de
tono, no fase ni amplitud analógica. Direct Sound conserva su reloj de
temporizador sin PSG; en modo combinado las muestras retenidas se mezclan
a 32 768 Hz. Para el ruido compara transiciones, repetición del registro
de 7/15 bits y envolvente. Wave RAM comprueba los bancos de 32/64 muestras,
las escrituras por byte/mitad/palabra, rotación y el ajuste de volumen al 75 %.

### Temporización experimental de lecturas de instrucciones

`--cart-fetch-timing` cuenta instrucciones ejecutadas en la salida Java
y modela las esperas secuenciales/no secuenciales del cartucho sin prefetch.
No se habilita por defecto en la Fábrica. La auditoría marca esta modalidad
como no exacta: no modela todos los accesos de datos, relleno del pipeline
ni interrupciones a mitad del bloque. `bash java/check-cart-fetch-timing.sh
[mgba_libretro.so]` comprueba la diferencia al añadir NOP en bucles ARM y
Thumb con dos valores de WAITCNT, y verifica que el oráculo ejecutó en ROM.

`bash java/check-bios-visual.sh [mgba_libretro.so]` comprueba la traducción
anticipada de LZ77 y RLE a VRAM (medias palabras) y EWRAM (bytes), para ARM
y Thumb. Reconoce la llamada BIOS directa y los puentes `SWI; BX LR` o
`PUSH {LR}; SWI; POP {PC}`. Se conserva el acceso original a la pila. Un puente
puede servir a varios llamadores: solo usa los datos traducidos si coinciden
la dirección de retorno y ambos argumentos. Se conservan los registros de salida,
los datos válidos y el relleno RLE sin leer el cartucho ni incluir el flujo
comprimido. EWRAM permite destino impar y una referencia LZ a distancia uno.
VRAM deja intacto el último byte si queda sin pareja y rechaza referencias a
medias palabras aún no escritas. IWRAM y destinos no canónicos quedan fuera.
Huffman (SWI 0x13) también admite símbolos de cuatro u ocho bits en EWRAM
alineada. Verifica el árbol y el flujo en palabras completas antes de emitir
los bytes, y deja intacto R3. Una llamada que no satisfaga las guardas no se
traduce.
Los relés ARM↔Thumb de salto literal también se reconocen cuando delegan en
`SWI; BX LR`. Se comprueba la dirección y el bit de modo del destino, y el
enlace se toma del llamador original. Los puentes con `POP {PC}` no se
usan para cambiar de modo.
Los filtros diferenciales (SWI 0x16 a 0x18) reconstruyen los valores con
aritmética modular de 8 o 16 bits. Se verifica el ancho de la cabecera, la
región de destino y que no haya una media palabra parcial en VRAM.
`BitUnPack` (SWI 0x10) valida además el descriptor de R2, los anchos de
entrada/salida y el sesgo opcional sobre cero. Solo traduce palabras
completas a EWRAM alineada, sin desbordar campos ni solapar código o descriptor.
Con datos preparados en RAM, la implementación dinámica consume también las
entradas que dejan una palabra de salida incompleta. Solo escribe las palabras
completas: R0 avanza por la entrada y R1 solo por los bytes escritos. Se
verifican ambas modalidades ARM/Thumb contra mGBA HLE.
`CpuFastSet` (SWI 0x0c) traduce solo el modo relleno con una palabra constante,
en lotes completos de ocho palabras a EWRAM o VRAM alineadas. No convierte
copias arbitrarias de datos del cartucho; también conserva la salida de R1 y R3.

`bash java/check-local-thumb-dispatch.sh` comprueba tablas de saltos
Thumb de direcciones pares usadas por `MOV pc,Rd`. En modo sin cartucho
el traductor reconoce la base por `LDR` literal o `ADR` y delimita la
tabla mediante el primer destino contiguo o un `CMP/BHI` explícito.
Traduce los destinos a un selector Java sin leer el cartucho. Se
conserva la rama predeterminada y el selector rechaza accesos fuera
del intervalo aunque se entre directamente al despacho.
También admite offsets relativos de 8 o 16 bits con `LDRB/LDRH` y
`CMP/BHI`. Conserva el desplazamiento de la instrucción original, para
que las instrucciones posteriores calculen el salto y actualicen los
indicadores como antes.
El verificador compara PC, CPSR y los demás registros, caso por caso,
con una compilación Java que sí lee las tablas originales desde la ROM.
Este contraste no sustituye una prueba en mGBA o Android.
Reconoce además los helpers Thumb-1 de libgcc `__gnu_thumb1_case_sqi`,
`__gnu_thumb1_case_uqi`, `__gnu_thumb1_case_shi` y
`__gnu_thumb1_case_uhi` con `CMP/BHI`. Distingue entradas de 8 y 16 bits
con signo y sin signo; comprueba LR y el índice en cada llamada y conserva las
instrucciones originales del helper salvo la lectura de la tabla.

`bash java/probe-detached.sh entrada.gba directorio-nuevo cuadros [perfil.json]`
reproduce un arranque en frío con las reglas de Fábrica. El archivo de
entrada se lee al compilar; la JVM del juego recibe un archivo vacío.
Se guardan por separado la auditoría, el registro de ejecución y, si
hay imagen, el último cuadro. Permite fijar `GBA2APK_EXPECT_ROM_SHA256`
y una secuencia `GBA2APK_KEYS`. Completar cuadros no prueba que un
juego sea jugable.

`bash java/check-irq-bootstrap.sh` verifica una familia de arranque
con DMA3: traduce el despachador ARM en IWRAM y materializa solo los
punteros de datos verificados. Los bytes de código no están
disponibles como datos en ejecución.

`node tools/cpuset-bank-audit.js entrada.gba informe.json` detecta un
productor Thumb de CpuSet a IWRAM y separa instrucciones alcanzables,
literales y zonas no clasificadas. Reporta los cambios ARM/Thumb y los
saltos indirectos no resueltos. Solo diagnostica: no instala el banco.

`bash java/check-cpuset-bank.sh` verifica el subconjunto que sí puede
instalarse con `--irq-bootstrap`: código ARM/Thumb alcanzable, intervalos
sin solapamientos, literales tipados y un llamador CpuSet con argumentos
comprobados. El código se vuelve a traducir para su ubicación en RAM.
Los demás bytes se marcan como no convertidos; una escritura a código
instalado lo invalida.

## Cobertura general y validación de juegos

La [matriz de cobertura](../tools/coverage-matrix.json) separa contratos
verificables con entradas sintéticas de recorridos en juegos concretos:

```sh
node tools/coverage-suite.js --plan
node tools/coverage-suite.js --quick /tmp/gba2apk-quick.json
node tools/coverage-suite.js --full /tmp/gba2apk-full.json
```

La matriz registra por separado aprobado, fallido y no ejecutado. Los
oráculos C contrastan resultados de instrucciones y bus. La auditoría de
codificación enumera los 65.536 valores Thumb y comprueba muestras de cada
familia ARM por condición; admitir una codificación no demuestra semántica
correcta ni tiempos exactos. El contrato de recursos verifica, en JVM y
sin construir APK, estructuras de arranque, gráficos, texto, audio y
persistencia con fixtures positivos y negativos. El informe señala las
áreas no verificadas; no existe una cifra única de compatibilidad.

Para validar un juego, compilar originalmente con el perfil vacío y
registrar SHA-256, secuencia de entrada, hitos visibles, primer fallo y
los bloques **realmente ejecutados**. Usar `java/probe-detached.sh` con
`GBA2APK_KEYS`, `GBA2APK_SNAPSHOT_FRAMES` y `GBA2APK_COVERAGE_FILE`. Repetir
trayectorias desde el cuadro guardado con `GBA2APK_RESUME` para probarlas
por separado. Verificar el guardado del propio juego y su reapertura en
otra JVM; un checkpoint del arnés no lo sustituye. La salida de la prueba
no acredita etapas no recorridas. Una ROM, su partida y sus gráficos
generados permanecen fuera del repositorio.

El arnés de persistencia verifica SRAM, Flash64, Flash128 y las EEPROM
serie de 512 B y 8 KiB, con exportación y reapertura en JVM distintas.
EEPROM se reconoce por la marca `EEPROM_V`. La geometría se obtiene del
protocolo DMA3 de 16 bits; no se da acceso general a bytes de ROM. El
estado listo se aproxima y aún no se certifican tiempos de escritura
físicos. Las pruebas no son evidencia de guardado en un juego concreto.

El eje de RAM ejecutable comprueba IWRAM y EWRAM por separado. Para una
copia de arranque mediante CpuSet o CpuFastSet, el traductor identifica las entradas
ARM/Thumb exportadas, emite los bloques de forma anticipada y solo
reconstruye literales demostrados. El arnés prueba rechazo antes de la
copia y tras una escritura superpuesta o un borrado de RAM. Esto no
equivale a traducir instrucciones nuevas generadas durante el juego.
Las tablas de arranque CRT también pueden declarar bancos de código en
ambas RAM. Sus filas solo se aceptan cuando prueban las entradas de
ejecución, los destinos, los literales y los rellenos. Los bytes que no
se clasifican como instrucciones o datos conocidos no se exponen al
runtime.
También se prueba una instalación posterior al arranque: un programa
Thumb espera una pulsación y después ejecuta CpuSet o CpuFastSet y salta
al banco copiado. El banco no está disponible antes de esa transición.

Ese descubrimiento no requiere jugar hasta la pulsación. El compilador
enlaza estáticamente la operación de copia (origen, destino y tamaño) con
una entrada de ejecución (por ejemplo, una llamada Thumb a un puente
`BX` cuyo registro carga el destino). Desensambla desde esa entrada
con el modo ARM/Thumb correspondiente. Un valor que solo parezca una
dirección de RAM no autoriza la ejecución. Si los argumentos se calculan
en vez de cargarse directamente, se comprueba un tramo Thumb acotado con
valores constantes; las lecturas indeterminadas y el flujo no analizado
interrumpen esa prueba.

Se puede comprobar antes de ejecutar cualquier cuadro:

```sh
node tools/recompiler.js entrada.gba 18000 --java-dir /ruta/nueva \
  --profile tools/profile-empty.json --no-cartridge --typed-crt --audit informe.json
```

El campo `staticRamCode.transfers` enumera los sitios demostrados por
el análisis estático de arranque/traslado: copia, rango y entradas
ARM/Thumb. No es un inventario de todo el código dinámico ni una traza
de juego. En ejecución se comprueban los argumentos y se habilita el
código traducido al producirse la copia; sobrescribirlo lo invalida.
Las trazas opcionales sirven para investigar caminos aún no demostrados,
no como requisito de esta traducción anticipada.

### Cotejo independiente con ROMs públicas de prueba

El arnés general tiene pruebas propias (`node tools/coverage-suite.js --full`).
Para una comprobación separada, usa los binarios publicados por [GBA Tests](https://github.com/jsmolka/gba-tests/tree/a7113b67e63f83a9b321696ddd7042ccfad6c881).
Coloca las ROMs seleccionadas en una carpeta local (por ejemplo, `ppu/shades.gba`
y `ppu/stripes.gba` como `shades.gba` y `stripes.gba`):

```sh
node tools/check-external-gba-tests.js /ruta/a/roms shades stripes
```

El comando comprueba el SHA-256, traduce con perfil vacío, corre sin ROM y
compara los colores RGB555 de todo el cuadro en `shades` y `stripes`. En
`arm thumb memory sram flash64 flash128` coteja la pantalla de éxito, usando el
texto y las coordenadas de la fuente del autor y los glifos de la entrada
local. Un programa abortado se marca
como `blocked`, y completar cuadros sin oráculo figura como `ran-unverified`,
no como aprobado. Un resultado distinto de `verified` produce código de salida 1.
No se incluyen ROMs, capturas ni archivos generados en el repositorio.

## Transporte de enlace local

Consulta la [matriz de validación Android](LINK-PLATFORM-VALIDATION.md). El
arnés puede activar el enlace en dos juegos traducidos, pero la interfaz de
transporte Android aún no está expuesta en un menú.

`LinkConnection` envuelve un par de streams de bytes fiables y ordenados con
un recurso de cierre común. La trama es `GBL1`, longitud de 16 bits big endian
y entre 1 y 4096 bytes. Un encabezado o tamaño inválido, o una trama truncada, cierra
la conexión; un EOF entre tramas es un cierre limpio. No definen el estado
ni el reloj serie de GBA.

- `TcpLink`: escucha en una dirección de interfaz explícita y acepta un peer por
  llamada; usa TCP local por IP y puerto, sin descubrimiento automático. No
  abrir al público: TCP no proporciona autenticación, cifrado ni aprobación de
  sesión. La UI futura deberá seleccionar la interfaz, confirmar el peer y
  manejar errores o cancelación.
- `BluetoothLink`: RFCOMM clásico seguro de Android, con UUID de servicio fijo y
  dispositivos previamente emparejados en Ajustes. Para Android 12+,
  el llamador solicita `BLUETOOTH_CONNECT` antes de iniciar la sesión; no
  hay escaneo, publicidad ni permiso de ubicación.
  [Documentación de Android](https://developer.android.com/develop/connectivity/bluetooth/bt-permissions).
- `UsbIpLink`: alternativa TCP cuando Android ya tiene una red IP por USB.
  Usa una dirección local de esa red, nunca cambia a Wi-Fi en silencio.
  El [alcance USB](USB-LINK.md) distingue esta opción de accesorios AOA y
  de un cable de carga.
- Ejecutar lectura, conexión y escucha en un hilo de I/O, no en el hilo de UI
  ni en el reloj del juego; el dueño del socket debe cerrarlo para cancelar.
  Pasar el transporte conectado a la capa de sesión es un trabajo aparte.

`bash java/check-link-transports.sh` comprueba tramas fragmentadas, entradas
inválidas, 600 mensajes en ida y vuelta por TCP loopback, EOF y cancelación
de escucha; con `ANDROID_JAR` también compila el adaptador RFCOMM.
No verifica Wi-Fi físico, Bluetooth físico ni una partida.

### Sesión del puerto multijugador

La sesión `MultiplayerSession` está separada de la UI y se ejecuta
en el hilo dueño de `MultiplayerSerial`. Para un transporte conectado,
`LinkMailbox` lee y escribe en dos trabajadores dedicados. Sus colas
acotadas ofrecen y entregan mensajes sin esperar a los sockets. Se cierra
el buzón explícitamente fuera del hilo de juego al salir o detectar un fallo.

Los mensajes de sesión ocupan exactamente 10 bytes: versión, tipo, rol,
un byte reservado cero, ronda de 32 bits y dato de 16 bits en big endian.
Cada extremo anuncia primero su disponibilidad (`HELLO`); el padre
solicita una ronda, el hijo captura su palabra y contesta, y el padre
emite `COMMIT`. Solo se admite una ronda activa y números consecutivos.
Una desconexión aborta la ronda pendiente en cada extremo; no hay rollback
si un extremo ya la completó, ni reanudación de una sesión rota.

`bash java/check-link-session.sh` verifica rondas y rechazos en memoria
y sobre TCP local con trabajadores de I/O. No cablea la sesión a
`Game`, no modela el tiempo por bit y no verifica juego entre teléfonos.

El runtime `Game` admite una sesión opt-in mediante
`attachMultiplayer`/ `detachMultiplayer` en el hilo del juego. Solo
intercepta el rango SIO multijugador cuando está seleccionado; las demás
lecturas y escrituras mantienen la ruta anterior. El hilo del juego
procesa la bandeja y publica el bit SIO de IF antes del siguiente bloque,
nunca desde un trabajador de transporte. La conexión y una ronda viva
no son estado serializable: no cargar puntos de control con una conexión
activa. El menú experimental se describe abajo.

`bash java/check-link-game.sh` ejecuta dos instancias `Game` en JVM sin
ROM, con instrucciones traducidas que escriben los registros SIO. Comprueba
el intercambio en memoria y por TCP loopback, IRQ, lecturas por byte/
halfword/word, desconexión y conservación de la ruta sin enlace. El
momento exacto del cable físico y los teléfonos son etapas distintas.

### Conexión Bluetooth en Android

En dos teléfonos ya emparejados desde Ajustes, abre **Enlace**: el primero
elige **Anfitrión Bluetooth**, el segundo **Invitado Bluetooth**, y ambos
seleccionan al otro teléfono. Desde Android 12 el permiso se pide solo al
elegir una función Bluetooth activa; tras concederlo, vuelve a **Enlace**
para seleccionar el otro equipo. Denegarlo no abre un socket; cancelar aborta el intento en curso.
**Diagnóstico Bluetooth** distingue hardware, permiso, radio y emparejamiento
sin abrir una conexión. **Cancelar o desconectar** y salir de la actividad
cierran recursos fuera del hilo principal; el juego recibe/desconecta la
sesión solo en su hilo. La indicación de transporte conectado no significa
que el juego haya entrado al modo multijugador.

`java/check-link-attempt.sh` verifica la propiedad del recurso y el cierre
antes/durante una conexión cancelada. La compilación en Android no sustituye
las pruebas físicas de permisos, emparejamiento y una partida.

### Pausar y reanudar

El botón nativo **Pausar / Reanudar** deja acabar el cuadro que ya estaba
en ejecución y no admite otro hasta reanudar. Limpia los controles y el
audio pendiente, y mantiene la escritura del guardado ordinario. La
elección de pausa se conserva al volver de otra app o recrear esta
actividad; no es un guardado instantáneo ni un slot.

La pausa manual se rechaza mientras se está abriendo o usando un enlace,
para no congelar a un participante unilateralmente. Para pausar,
desconecta primero. Tampoco se inicia un enlace si el juego está pausado.
Salir de la actividad sigue deteniendo el juego y cerrando el enlace.
`bash java/check-app-pause.sh` verifica la política y carreras entre hilos;
no verifica gestos ni el ciclo de vida de un teléfono real.

### Base de almacenamiento para estados instantáneos (JVM)

`java/state/` contiene **solo el almacenamiento** de tres slots de estados
opacos. Vive fuera de las fuentes que se empaquetan en la APK y no está
conectado a una interfaz ni a la captura de `Game`. El directorio privado de
pruebas usa `instant-states/<SHA-256 del cartucho>/slot-{1,2,3}.*`, separado
de los archivos de guardado ordinario `.sav`.

Cada generación valida versión de envoltorio, versión del estado, identidad
de cartucho, número de slot, tamaño y SHA-256 de metadatos más contenido.
El límite es 8 MiB por estado. Se sincronizan temporales antes de reemplazos
atómicos dentro del mismo directorio y se conserva la última generación
válida como respaldo. Una lectura recuperada se identifica sin reescribir
el slot. Una generación incompatible no se interpreta, no se reemplaza
a ciegas ni dispara un retroceso silencioso de versión.

`bash java/check-instant-slots.sh` verifica el contrato en un sistema JVM
con bloqueo de archivos, reemplazo atómico y sincronización de directorios.
No es una prueba de almacenamiento Android. Para conectarlo después:
definir un códec de estado estable que no dependa del arnés por reflexión;
validar y aplicar una captura en el hilo dueño de `Game`, entre cuadros
y sin conexión activa; probar el backend atómico en el almacenamiento de
la app (incluido el Android mínimo) antes de mostrar los botones. Restaurar
un estado no debe sobrescribir el guardado ordinario.

### Diagnóstico de límites de línea afín

`bash java/check-visible-affine-boundary.sh` compara la evolución actual de
`Game` con el modelo aislado. La prueba documenta dos diferencias: una escritura
CPU que llega tras el inicio de la línea afecta la muestra de esa línea, y la
ruta actual aplica la ráfaga DMA entera al comenzar HBlank. El modo
`--require-line-latch` exige la nueva semántica y falla hasta que exista una
implementación productiva. El diagnóstico no se cuenta como prueba de
fidelidad en la matriz.

`bash java/check-visible-affine-cpu.sh` verifica por separado el modelo
experimental de escrituras CPU con instantes de entrega explícitos. Abarca
las coordenadas BG2/BG3, palabras divididas entre líneas y ambos órdenes
posibles en un empate. No mide ciclos de CPU, no altera DMA y no elige el
orden de empate del hardware.

### Apotris: replay frío de colocación y rotación (opcional)

Con clases Headless **ya emitidas sin cartucho y con perfil vacío**, una copia
legal de Apotris 4.2.0 y mGBA libretro externo (calibrado con 0.10.5):

```sh
bash java/check-apotris-gameplay.sh APOTRIS.gba MGBA_LIBRETRO.so CLASSPATH DIRECTORIO_NUEVO
```

No recompila, instala APK ni necesita dispositivo. Abre dos JVM limpias con
entrada de cero bytes (sin save/snapshot), una con los botones de prueba y
otra sin esos botones. Sólo mGBA abre la ROM externa. Verifica dos piezas
fijadas, una rotación y la aparición de la siguiente pieza, y compara 83
cuadros de cada rama con el oráculo en RGB555. La única región excluida es el
cronómetro (x40–71, y8–15); el tablero, los efectos y la vista previa sí se
comparan. El desfase calibrado se aplica a este tramo, no a todo el juego.

La salida contiene capturas y diagnósticos locales; no se incluyen en el
repositorio ni en CI. El resultado verifica este cambio de estado, no la
partida completa ni la ejecución en Android.

Para verificar Hold, usa los mismos insumos con
`bash java/check-apotris-gameplay.sh --hold APOTRIS.gba MGBA_LIBRETRO.so CLASSPATH DIRECTORIO_NUEVO`.
Las dos rutas llegan a F900. La activa verifica que R almacena la pieza,
un segundo R antes de colocar no altera la cola, y que un intercambio con
el recuadro ocupado recupera la pieza sin consumir otra de la cola.
La rama de control no pulsa R. Compara F799–900 en ambas ramas con los
mismos límites de imagen: sólo se omite el pequeño cronómetro.

`bash java/check-apotris-gameplay.sh --restart APOTRIS.gba MGBA_LIBRETRO.so CLASSPATH DIRECTORIO_NUEVO`
reutiliza las clases ya compiladas. Arranca con cartucho de 0 bytes, sin
save ni snapshot; provoca Game Over, selecciona Done, confirma el récord,
elige Play Again y comprueba READY, tablero vacío, marcador cero y pieza
nueva. Dos corridas prueban que Izquierda desplaza la pieza ocho píxeles y
que el desplazamiento persiste al soltar. El movimiento se compara por
separado en JVM y mGBA; no se exige que la nueva pieza o la cola sean
idénticas. No certifica paridad visual ni ejecuta Android.
