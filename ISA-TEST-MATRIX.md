# Matriz reproducible de ARM y Thumb

El arnés de escritorio prueba el traductor y el Java que genera, sin
Android, ROMs comerciales, descargas ni perfiles por juego. La matriz
selecciona de `tools/coverage-matrix.json` las pruebas de codificación
y ejecución; no activa automáticamente trabajos de CI.

## Cómo ejecutarla

En Linux, desde la raíz del repositorio, usa Node.js 20 o posterior, Bash,
un compilador C99 disponible como `cc` (o indicado en `CC`) y un **JDK
completo** (p. ej., Temurin 21) con `java` y `javac` en `PATH`. Si fijas
`JAVA_HOME`, debe apuntar al mismo JDK. Las pruebas que solicitan
`javac --release 8` necesitan el soporte real de esa opción; no uses un
JRE ni sustituyas `--release 8` por `-source 8 -target 8` en una
validación oficial.

```sh
# Enumera las pruebas; no las ejecuta.
node tools/check-isa-inventory.js --plan

# Ejecuta las pruebas en serie; devuelve un código no cero si alguna falla.
node tools/check-isa-inventory.js --verify > isa-report.json
```

El JSON conserva el estado y las líneas de evidencia por prueba; el
inventario agrega los contadores de codificaciones. Opcional: con `jq`,
`jq '.gates | map(.) | group_by(.status) | map({estado: .[0].status, total: length})' isa-report.json`.

## Qué se midió

En el árbol restaurado (base `fff13b6`, más las 48 fuentes exactas de
pruebas recuperadas de `15472e438f7e0d82f65037fc7a29a9e3f8e09212`),
pasaron las **25 de 25** pruebas:

- Inventario: 60,176 codificaciones Thumb clasificadas, sin faltantes ni
  admisiones fuera del inventario, y 600 pares representativos de ARM
  repartidos en 10 familias, sin faltantes.
- Cuatro comparadores independientes escritos en C: 171,064 casos
  cotejados con el Java traducido (ALU/flags: 18,216; multiplicación:
  150,592; memoria: 576; transferencias múltiples: 1,680).
- También hay 696,320 estados de aritmética Thumb de PC/SP, 2,560 casos
  de predicación y 2,758 vectores de registros de estado. Los 266 accesos
  no admitidos a esos registros se reportan explícitamente.

**Alcance de esa ejecución:** el entorno de recuperación tenía el módulo
compilador del JDK 21, pero no el ejecutable `javac` ni el archivo
`ct.sym`. Un adaptador temporal externo al repositorio invocó el módulo
con `-source 8 -target 8` en vez de `--release 8`. El resultado confirma
la ejecución del arnés y la generación de clases objetivo 8 con ese
compilador, pero no comprueba el uso exclusivo de APIs de Java 8. Para
repetir esto último, ejecuta el comando con un JDK completo, sin adaptador.

La muestra ARM no es exhaustiva. Esta matriz no prueba temporización
física, un juego entero, la compilación APK ni Android. El comparador
externo FuzzARM no se ejecuta en esta matriz.

## Contraste breve con mGBA

Para reproducir juntos un salto Thumb desde RAM, el borrado selectivo de
memoria de BIOS y los coeficientes alfa durante el dibujo, usa una copia
sin cambios del código de mGBA 0.10.5 y la carpeta donde se compiló
`libmgba.a` de esa misma revisión:

```sh
tools/tests/check-detached-stock-mgba-smoke.sh /ruta/mgba /ruta/build-mgba
```

La prueba fija la revisión del árbol local de mGBA y genera sus propias
entradas. No descarga juegos ni sustituye la matriz ISA. El directorio
de compilación debe corresponder a ese mismo árbol.

### Matriz ampliada con mGBA de referencia

`bash tools/tests/check-detached-stock-mgba-smoke.sh --extended FUENTES BUILD_ESTATICO LIBRETRO_SO`
añade saltos ARM/Thumb desde RAM, sprites afines de tamaño doble y recorte,
pendientes BG2 con signo, serie sin cable, registros PSG sin uso y la prueba
optativa de tiempos de byte en WRAM. El archivo libretro es una biblioteca
ejecutable: utiliza solo una compilación de confianza de la misma revisión.

La matriz se ejecuta en orden, genera cartuchos propios y elimina los
artefactos de trabajo al terminar. Compara Java sin ROM con mGBA; no certifica
Android, compatibilidad con juegos comerciales ni precisión de cada ciclo.

Usa `--cpu` o `--ppu` con solo las fuentes y el build estático si estás
depurando un frente concreto. Con `--cpu` puedes añadir el libretro como
tercer argumento para cubrir también bancos de registros e instrucciones
en frío, sin ejecutar PPU ni I/O. Usa `--io` con los tres argumentos para aislar
registros serie, audio, DMA y temporización optativa. `--extended` corre
los tres frentes. Sin opción se mantiene la comprobación rápida original.

La prueba de direccionamiento DMA incluida en `--io` y `--extended`
verifica los cuatro canales con arranque inmediato, dos anchos y cruces
entre espejos de WRAM. Compara 384 casos ARM y Thumb contra Java sin ROM,
mGBA y un modelo de bytes independiente. No cubre el arbitraje entre
canales activos a la vez ni el instante exacto de una interrupción.


La matriz `--extended` incluye además dos pruebas de bancos ARM: transferencias
múltiples privilegiadas al banco de usuario y restauración de estado al
escribir PC. El modelo de registros y mGBA se comparan con Java en frío
sin ROM; no se verifica la secuencia física de entrada de una interrupción.

Tres comprobaciones en frío adicionales usan el libretro fijado con
`--extended`: llamadas ARM condicionales hacia delante y atrás, observando
LR dentro de la función y tras el retorno; sumas/copias Thumb con
registros altos y ambas alineaciones de PC; y 24 casos Thumb de ajuste
escalado de SP y acceso a marcos de pila en IWRAM y EWRAM. Se contrastan
contra un modelo independiente y Java sin el cartucho. La prueba de pila
modifica solo el cálculo de una dirección y comprueba que ni el valor
guardado ni las banderas cambien. Estas pruebas no miden tiempos de Timer0.

### Comprobación corta de contratos en frío

`bash tools/tests/check-detached-stock-mgba-smoke.sh --core-contracts FUENTES BUILD_ESTATICO LIBRETRO_SO`
ejecuta cuatro pruebas independientes con mGBA fijado y Java sin cartucho:
predicados y extremos de salto Thumb, ajustes de SP, recorte de sprites por
la coordenada X de nueve bits durante el dibujo y lectura serial de páginas
EEPROM por DMA3. Usa cartuchos sintéticos y controles que cambian una parte
del programa o modelo para comprobar que las pruebas distinguen errores.
Esta comprobación no sustituye la matriz extendida y no mide tiempos exactos
de bus, un juego completo ni Android.

La comprobación corta también compara CMP/CMN y TST/TEQ ARM con Operand2
desplazado. Distingue banderas aritméticas y lógicas, y verifica que las
instrucciones de comparación no escriben un registro de destino.
Para diagnosticar, por separado, escrituras anchas hacia SRAM, ejecuta
`node tools/tests/detached-sram-wide-bus-gap.js LIBRETRO_SO`. Confirma la
coincidencia con escrituras de un byte y caracteriza diferencias de modelo
en escrituras de 16/32 bits: no trata una diferencia conocida como paridad
ni deduce el resultado de una SRAM física a partir del emulador.

El límite de conteo DMA inmediato también se compara para canales 0–3,
ancho de 16/32 bits y conteo bruto cero, sin inferir temporización física.

La prueba `detached-thumb-multiple-base-stock.js` (incluida en
`--core-contracts`) cubre 640 cargas múltiples Thumb `LDMIA` desde arranque
frío. Cruza el fin físico de EWRAM e IWRAM desde dos espejos, con los ocho
registros base, las cuatro alineaciones y listas dispersas y completas.
El modelo independiente comprueba los registros, el estado y las palabras
a ambos lados de cada lectura: si la lista incluye la base, se conserva el
valor cargado; si no, se actualiza la dirección sin perder sus bits bajos.
Una mutación de un bit en la lista comprueba que únicamente cambien los
dos registros previstos. No mide los ciclos ni realiza pruebas de hardware.

El test de un paso `detached-empty-ldm-source-lanes.js` contrasta 192
transferencias LDM/POP en dos disposiciones. Un POP Thumb de lista vacía
carga un solo destino como un POP explícito de PC, pero desplaza SP 64
bytes en lugar de cuatro. WRAM lee la palabra alineada; SRAM lee el byte
de la dirección original y lo replica. La prueba de mGBA inspecciona el
destino cargado, no la tubería posterior del POP vacío.

`detached-arm-predicate-contract-stock.js` cruza las 15 condiciones
definidas de ARM7TDMI con los 16 valores de NZCV. Cada una de las 240
filas arranca en la ROM sintética, observa si se ejecuta ADDS y si la
misma condición habilita STR con actualización de la base. Comprueba
que al fallar la condición no se alteren memoria, dirección ni banderas,
sin confundir la bandera calculada por ADDS con la entrada de STR. Un
cambio EQ→NE de un solo bit altera únicamente la escritura y su base
en la fila elegida. Coinciden el modelo independiente, mGBA y Java sin ROM.

`detached-arm-block-alias-stock.js` verifica 256 LDM/STM ARM en frío,
con los cuatro modos de direccionamiento, W activado/desactivado y base
alineada o desalineada en EWRAM/IWRAM. Cruza la base ausente o presente
como primer, segundo o tercer registro. Compara 3.328 observaciones por
motor. En 32 casos STM con W y base no inicial, Java almacena la base
actualizada y mGBA la previa; ambos actualizan el registro. La prueba
exige ese contraste concreto, que se explica por el bucle de almacén
antes del writeback en mGBA. El [manual ARM7TDMI DDI 0029E](https://blogs.igalia.com/aboya/files/2025/08/ARM7TDMI-Manual-1995.pdf)
describe el valor actualizado cuando la base no es el primer registro;
esta prueba no mide una consola física.
Al desactivar W en una sola instrucción desaparece esa discrepancia sin
alterar otros casos. Java ejecuta después de borrar la ROM sintética.

`detached-thumb-register-transfer-stock.js` contrasta las ocho cargas y
escrituras Thumb con desplazamiento de registro: palabra, byte, media
palabra y cargas con signo. En 384 casos fríos se cruzan dos alineaciones
de código, EWRAM/IWRAM, las cuatro posiciones del byte y destinos que
reutilizan la base o el índice. El modelo verifica los registros, las
banderas y ambas palabras de memoria. Una mutación STR→STRB modifica solo
el byte previsto. Java ejecuta tras eliminar el cartucho sintético; no
se mide la temporización del bus.

`detached-thumb-carry-arithmetic-stock.js` comprueba 240 casos de ADC y
SBC Thumb desde arranque frío en dos alineaciones. Entre ambos valores
de C inicial, pares en los límites de 32 bits y operandos que comparten
registro, contrasta resultado, registros conservados, NZCV y las ramas
de C/Z/V con mGBA y un modelo entero independiente. Cambiar un solo bit
del C inicial modifica solo el resultado y los consumidores esperados
de un caso. La prueba ejecuta Java después de eliminar la ROM sintética;
no exige ciclos exactos ni mide hardware.

`detached-thumb-high-cmp-stock.js` verifica 120 comparaciones Thumb con
registros altos en dos disposiciones desde arranque frío. Usa PC como
operando izquierdo y derecho, comprueba NZCV y tres ramas consumidoras,
y verifica que los registros fuente no cambien. La mutación de un bit
selecciona un registro distinto y solo cambia los indicadores y sus ramas.

`tools/tests/check-overlapping-obj-priority-mgba.sh MGBASRC MGBABUILD`
comprueba 128 cuadros sintéticos con dos sprites superpuestos. Las
escrituras ARM y Thumb cambian la prioridad durante el dibujo y el
intervalo horizontal. El modelo comprueba qué sprite gana el empate por
índice OAM y que sus píxeles transparentes no tapen el sprite de atrás.
Invertir el desempate invalida los cuadros esperados. No mide el ciclo
exacto en hardware ni modifica el código de dibujo.

`tools/tests/check-obj-shape-size-mgba.sh MGBASRC MGBABUILD` comprueba
los 12 tamaños y formas legales de sprites regulares en 384 cuadros
sintéticos. Dos sitios reubicados traducen escrituras ARM/Thumb en los
atributos OAM durante el dibujo o el intervalo horizontal. El modelo
independiente comprueba el paso entre filas de mosaicos en modo 1D y el
recorte parcial al cruzar el origen izquierdo. El Java se ejecuta después
de borrar el cartucho sintético. Permutar ancho y alto invalida al menos
64 cuadros por atributo y disposición. No mide ciclos en hardware ni
cambia el código de producción.

`tools/tests/check-affine-obj-double-live-mgba.sh MGBASRC MGBABUILD`
verifica 192 cuadros al activar y desactivar el doble tamaño de sprites
afines mediante escrituras ARM y Thumb de OAM, durante el dibujo y durante
HBlank. Cubre tres matrices y posiciones, recorte en los cuatro bordes,
texturas de 4/8 bpp y disposición de mosaicos 1D/2D. El tamaño de la
textura no cambia; el centro de la caja transformada sí. El modelo que
mantiene fijo ese centro falla en los 192 casos. Stock mGBA y Java, tras
borrar el cartucho sintético, coinciden con el modelo correcto píxel por
píxel. No se mide el ciclo de escritura exacto en hardware.

`tools/tests/check-bitmap-direct-msb-mgba.sh MGBASRC MGBABUILD` comprueba
96 cuadros de color directo, en modo 3 y en las dos páginas del modo 5.
Las escrituras ARM y Thumb cambian un píxel durante el dibujo o HBlank;
la lectura de VRAM conserva los 16 bits. Al dibujar y mezclar con un
sprite semitransparente se usan solo los 15 bits RGB: el negro con bit
15 activo no se vuelve transparente. Un modelo que interpreta ese bit
como transparencia falla en todos los cuadros. Stock mGBA y Java, sin
cartucho tras traducir, se comparan píxel por píxel con el modelo correcto.

`tools/tests/check-affine-bitmap-overflow-mgba.sh MGBASRC MGBABUILD`
contrasta 128 cuadros sintéticos del bit de desbordamiento de BG2.
La misma clase de escritura ARM o Thumb, durante el dibujo o HBlank,
cambia el recorte a repetición en el fondo afín con mosaicos (modo 2).
En cambio, el bit es legible pero no cambia el recorte de los bitmaps
(modos 3, 4 y 5). Se comprueban los bordes por ambos lados de cada eje,
las dos páginas cuando se admiten y ambos sentidos de escritura. El
modelo que intercambia las reglas de ambos tipos de fondo no coincide
con ningún cuadro. Se borra el cartucho sintético antes de ejecutar el
Java; no se mide el ciclo real de hardware.

`detached-thumb-address-formation-stock.js` cubre los dos orígenes
del formato Thumb 12, los ocho registros de destino, ambas alineaciones
del código y cinco desplazamientos, incluidos los extremos. En 320
casos fríos, verifica que PC se redondee tras sumar cuatro, que SP
conserve sus bits bajos incluso tras desbordar 32 bits, y que no se
alteren SP, NZCV ni otros registros. Una mutación del bit selector
cambia solo el resultado previsto. El modelo independiente coincide
con mGBA y con Java tras borrar la ROM sintética.


`tools/tests/check-obj-alpha-target-order-mgba.sh MGBASRC MGBABUILD`
comprueba 96 cuadros de mezcla de sprites semitransparentes. Dos fondos
de mosaicos se alternan como el píxel visible más cercano por prioridad
y por su índice transparente. Se cambia el segundo destino de BLDCNT
entre ambos fondos y el color de fondo mediante escrituras ARM/Thumb
durante el dibujo y HBlank. El sprite solo mezcla con el píxel visible
más cercano si este está seleccionado; no salta una capa opaca no
seleccionada. Un modelo que la salta falla en todos los cuadros.
La prueba compara píxeles con mGBA y Java tras borrar el cartucho.

`tools/tests/check-window-mask-cpu-phase-mgba.sh MGBASRC MGBABUILD`
incluye 48 cuadros con una sola escritura de palabra ARM/Thumb sobre
WININ/WINOUT, además de los 48 controles existentes de media palabra.
Los dos registros afectan la misma frontera de dibujo, incluso en
HBlank; WIN0 conserva prioridad y la máscara OBJ no se filtra hacia
el exterior. Se comprueba la lectura con bits reservados en cero y se
rechaza un modelo que pierde cualquiera de las mitades. Los 96 cuadros
se comparan píxel por píxel con mGBA y con Java sin cartucho.
