# Holdout compuesto ARM7TDMI

`bash java/check-composite-holdout.sh [ruta/a/mgba_libretro.so]`

Requiere GNU binutils ARM (`arm-none-eabi-{as,ld,objcopy,nm}`, o un
prefijo en `ARM_NONE_EABI_PREFIX`), Node y Java con compilador. El programa
escrito en ensamblador se construye fuera del traductor, sin un perfil de
título. No se guardan sus binarios.

Un arranque ARM instala dos callbacks Thumb independientes de 32 bytes.
DMA3 copia uno a EWRAM en palabras y otro a IWRAM en medias palabras. Se
comprueban ambas llamadas y su regreso a ARM, el writeback del productor
STMIA, el efecto de cada callback, la descompresión tipada de otro recurso
RLE y los centinelas frente a escrituras fuera de esos rangos. Antes del
arranque los dos callbacks se rechazan; al sobrescribir el código de EWRAM
se revoca sólo esa autorización. La JVM se ejecuta tras quitar el binario.

El core mGBA de confianza es opcional. Compara las mismas diez palabras
publicadas por el programa, incluidos los cuatro centinelas y la firma
terminal; no certifica temporización, GPU, audio ni rendimiento.

## Accesos escalares impares en espejos de WRAM

`bash java/check-scalar-ram-mirrors.sh [ruta/a/mgba_libretro.so]` construye
cuatro variantes independientes: ARM y Thumb, cada uno en el último byte
de un espejo de EWRAM (`0207ffff`) o IWRAM (`0300ffff`). Comprueba la
rotación de LDR/LDRH, la extensión de LDRSH, la alineación de STR/STRH, la
visibilidad por la dirección canónica y dos canarios vecinos. La firma se
construye en ejecución, de modo que no existe como constante en el ROM.
La JVM también revisa PC/modo terminal tras borrar su cartucho; mGBA
contrasta los diez valores publicados, no los ciclos.

## IRQ latente, veneer y restauración de SPSR

`bash java/check-irq-veneer-return.sh [ruta/a/mgba_libretro.so]`
ensambla dos variantes del mismo programa, sin semillas ni inyección del
host. El programa publica el vector en IWRAM, aguarda VBlank con IME
deshabilitado, y habilita la IRQ desde Thumb. La rutina ARM reconoce IF,
llama a un callback Thumb y vuelve a ARM antes de entregar el retorno al
BIOS. Una variante conserva Z en SPSR y la otra lo modifica explícitamente;
la rama Thumb posterior comprueba la diferencia. Se comparan las diez
palabras de EWRAM en mGBA, con centinelas, SPSR inicial, efecto del callback
y confirmación de IF. La JVM sin cartucho comprueba también CPSR final.
Esta prueba no verifica el ciclo exacto de entrega ni IRQ anidadas.

## VCOUNT, entrada y acumuladores dependientes del arranque

`bash java/check-vcount-input-accounting.sh /ruta/a/mgba_libretro.so`
ensambla una espera Thumb que resta KEYINPUT una vez por vuelta de
VCOUNT (visible→VBlank) hasta pulsar Start. Una segunda variante
ejecuta primero 16 384 vueltas de trabajo ARM. Se prueban Start F20 y
F21 (1-based), con Java habitual, Java `--cart-fetch-timing` y mGBA.

| Arranque | mGBA F20/F21 | Java por defecto | Java fetch optativo |
| --- | --- | --- | --- |
| Sin trabajo ARM | 19/20 | 20/21 | 20/21 |
| Con trabajo ARM | 16/17 | 20/21 | 18/19 |

En todos los casos mover Start un cuadro añade exactamente una
vuelta y una resta de `0x3ff`, y el invitado ve Start a VCOUNT 160.
En el caso corto la primera lectura ya difiere: VCOUNT 126 en mGBA
y 0 en ambos Java. En el caso largo el trabajo cambia el número de
vueltas en mGBA y en Java optativo, pero no en Java por defecto. Por
tanto la fase de arranque y el coste del trabajo previo son fuentes
identificables de desfase; el reloj de cartucho optativo no iguala
la referencia. No se localiza una única causa microarquitectónica
ni se cambia configuración, semillas o ROMs de juegos.

## Lecturas de datos GamePak próximas a Timer0 IRQ

`bash java/check-cart-data-irq.sh /ruta/a/mgba_libretro.so` mide
cuatro binarios GNU (ARM/Thumb y WAITCNT 0014/4014). El código ARM
publica un vector, arma Timer0 y ejecuta doce cargas literales de
datos del cartucho, con un contador de progreso. El invitado observa
la primera IRQ entregada, publica el contador y el temporizador y
deshabilita el timer. No se simula una interrupción desde el arnés.

El valor leído, 12 lecturas totales, confirmación de IF y firma
terminal coinciden en mGBA y las dos modalidades Java sin cartucho.
El instante observable no coincide:

| Modo de lectura | mGBA 0014→4014, lecturas antes de IRQ | Java normal | Java fetch optativo |
| --- | --- | --- | --- |
| ARM | 3→5 | 12→12 | 12→12 |
| Thumb | 5→7 | 12→12 | 12→12 |

Las cargas literales probadas se convierten en valores tipados durante
AOT: no hay lecturas de una ROM oculta en Java. El bloque largo y la
ausencia de prefetch real impiden inferir la latencia exacta. Este
diagnóstico no aísla su contribución relativa ni acredita hardware.

**Control de cortes (medición inicial con recarga `ff80` en ambas modalidades):** el mismo binario enlazado contiene tres ramas
que el invitado no ejecuta. Se incluyen como entradas de diagnóstico
sólo al traducir la variante partida, lo que fuerza claves Java
después de las lecturas 3, 6 y 9. El arnés verifica que estas claves
no existan en el Java unido y que sí existan en el partido. mGBA
ejecuta el mismo binario una vez por pareja: no se agrega un salto
ejecutado ni cambia la secuencia de opcodes medida.

Con las dos configuraciones WAITCNT, Java fetch ARM pasa de ver IRQ
después de 12 cargas a verla después de 9. Java normal ARM y las
dos modalidades Thumb se quedan en 12; sus cortes previos no bastan
para observar un IRQ ya pendiente en estas mediciones. Los controles
funcionales siguen iguales. Comparar los dos Java aísla el efecto
de la partición del coste de instrucciones adicionales del invitado.
No separa las decisiones del planificador de los costes Java
que también pueden cambiar con la partición (el muestreo del timer
normal ARM difiere incluso cuando ambos terminan con 12 lecturas).

**Cortes escalares automáticos (optativos):**
`--no-cartridge --cart-fetch-timing --irq-scalar-boundaries`
agrega oportunidades de atender IRQ cada cuatro instrucciones ya
traducidas de un bloque escalar ROM autocontenido. No cambia el
planificador ni activa una ruta de interpretación. No divide bancos
trasladados, bloques con prólogos/reemplazos de recursos, efectos
no clasificados o entradas internas en conflicto. La cola de IRQ
puede volver a una clave ARM/Thumb real, con PC de la siguiente
instrucción y sin reiniciar el bloque.

El holdout usa recarga `ff80` en ARM y `ffc0` en Thumb para que
el reloj fetch existente alcance el plazo dentro de ambos bloques
(y no para reproducir un juego). Con WAITCNT 0014 y 4014, Java fetch
unido ve 12/12 cargas antes de IRQ, el control manual 9/12 y la
variante automática 7/12. mGBA observa ARM 3/5 y Thumb 2/4 con estos
umbrales. JVM confirma una sola entrada en la rutina, las 12 cargas,
sus valores y el retorno al PC/mode ARM esperado. No se ha corregido
el prefetch ni el reloj predeterminado y no se reclama latencia exacta.

**Control denso y coste de despacho:** con `GBA2APK_IRQ_DENSE=1`
se habilita además un perfil exclusivamente de diagnóstico que fuerza
un corte por instrucción de la secuencia medida. No se ejecutan las
ramas de ese perfil. El arnés suma también los costes devueltos por
`Program.run` para el camino completo hasta el final de la medida,
en una JVM separada que no avanza dispositivos ni entrega IRQs.

Los cuatro cortes Java fetch (unido, manual, automático y denso)
suman **206 ARM / 106 Thumb** para ambos WAITCNT. Aun así, los
contadores al entregar la IRQ son **12, 9, 7, 7**, respectivamente.
El corte por instrucción mueve otra vez el valor visto del timer
pero no reduce las siete cargas. El control descubre además que el
redondeo por bloque del modo predeterminado añade una unidad ARM
al partir manualmente (65→66); en Thumb queda 61→61. No se mide
tiempo de CPU del host.

En este caso, el coste de despacho optativo sólo contabiliza fetch
de instrucciones sin prefetch; el valor tipado no aplica la espera
del acceso literal de datos GamePak que sí ejecuta mGBA. El resto
de la discrepancia no se elimina agregando cortes, y no se atribuye
por completo a una sola parte (también quedan la interacción de la
cola de prefetch y la entrada al IRQ). Siguiente paso general:
anotar AOT los accesos de datos demostrados aun cuando su valor sea
Java constante; combinar esos accesos con fetch y WAITCNT en una
línea temporal optativa, avanzar dispositivos al retiro y verificar
la admisión de IRQ con el siguiente PC. Antes de ampliar cobertura
o habilitar predeterminados, contrastar datos ROM frente a RAM,
WAITCNT con/sin prefetch, dirección y anchura, predicado inhibido y
los modos de IRQ. No cambiar el valor de ninguna carga ni emular
accesos a una ROM ausente.

## Prototipo fuera de producción: espera de datos AOT

`bash java/check-aot-data-wait.sh /ruta/a/mgba_libretro.so` construye doce
ROM sintéticas: ARM o Thumb, WAITCNT `0014` o `4014`, y tres rutas de
16 instrucciones. En ARM la ruta sin acceso usa EQ falso; en Thumb un
salto toma un carril de NOP y deja las cargas literales en un carril
dormido, sin predicar la carga. Los otros dos carriles ejecutan 16 cargas
de palabra IWRAM por registro o de GamePak literal. Se compara el dato
guardado y luego el temporizador. Java ejecuta sin ROM y con la opción
experimental de coste de fetch, sin el modelo de datos. Cada variante
fuerza el arranque mGBA en cartucho (imagen superior a 256 KiB) y
comprueba por un testigo del PC leído por el huésped que ejecuta en
`0x08xxxxxx`. Una imagen corta con esta cabecera sintética se
autodetectaba como multiboot en mGBA; en esa ruta ARM un literal PC
se leía desde EWRAM y no medía GamePak.

| Modo / WAITCNT | Desviado, IWRAM y GamePak en mGBA | Java fetch | Residuos |
| --- | --- | --- | --- |
| ARM / 0014 | 97, 161, 241 | 138, 138, 138 | 0, +32, +32 |
| ARM / 4014 | 94, 94, 238 | 138, 138, 138 | 0, -32, +32 |
| Thumb / 0014 | 78, 142, 222 | 50, 52, 52 | 0, +30, +30 |
| Thumb / 4014 | 75, 75, 219 | 50, 52, 52 | 0, -34, +30 |

Los residuos descuentan el diferencial Java y la referencia de datos
**sin prefetch** (0/+32/+112). El modelo offline verifica código Java
emitido, predicado ARM, anchura y origen literal/registro; sólo modela
WAITCNT `0014` (un ciclo interno más una palabra IWRAM o GamePak N+S).
MMIO y el modo prefetch están fuera de ese modelo. Sin prefetch, ARM y Thumb
conserva la diferencia GamePak−IWRAM de +80, pero ya no coincide al
comparar una carga con un NOP. Al activar prefetch, mGBA reduce el
diferencial IWRAM−NOP de +64 a 0 sin reducir GamePak−NOP (+144 en ambos
casos). Se deja como diagnóstico: ni el coste Java de ruta ni este
control determinan por separado arbitraje, recarga de pipeline o IRQ;
no hay predicción de prefetch ni cambio de producción.

## Diagnóstico optativo: destino de LDM^ y SPSR

`bash java/check-arm-ldm-spsr.sh /ruta/a/mgba_libretro.so` compara un
retorno de excepción sintetizado: código GNU en cartucho, modo IRQ,
`LDMIA r4!,{r0,sp,lr,pc}^`, dirección PC **par** en un marco EWRAM y
SPSR con T=1. El [ARM Architecture Reference Manual, DDI 0100I, LDM
(3)](https://speetis.fei.tuke.sk/MikroprocesorovaTechnika/_materialy/Cortex/ARM_ref_manual.pdf#page=190)
explica la restauración del estado desde SPSR para ARMv4T; no se deduce
Thumb del bit 0 de la palabra del marco.

El huésped verifica cartucho con PC en 0x08, conserva los SP/LR de
System y verifica las palabras nuevas de los bancos IRQ, los flags
restaurados, la carga de R0 y el writeback. Un LDM predicado falso
precede al retorno; su base no cambia. mGBA obtiene los mismos diez
resultados en ambos binarios. Java sin ROM coincide si hay una semilla
Thumb impar en una palabra no leída. Si esa única palabra se hace
cero, el compilador ya no emite la entrada Thumb correcta en
`08000278`; el script clasifica la brecha y retorna 1. El arnés compara
las imágenes byte a byte salvo dicha palabra no usada.

Estrategia acotada para una futura semilla: comprobar en todos los
caminos entrantes un modo de excepción concreto y una escritura
dominante del SPSR de ese mismo banco, con T conocido. Probar también
el productor del slot PC exacto que consume el LDM (base, modo de
direccionamiento y posición de PC en lista), y que ni la base ni
esa palabra puedan cambiar entre el productor y el consumidor. En
esta muestra, `MSR CPSR_c` selecciona IRQ, un `STMIA` local escribe
el slot PC desde un literal tipado y `MSR SPSR_fc` recibe un literal
con T=1, sin llamadas. Fuera de esa prueba, devolver frontera
indirecta sin adivinar: incluir entradas alternativas que omiten
cada productor, una escritura que alcance el slot y un SPSR
sobrescrito o desconocido. Sembrar sólo código Java, sin reescribir
LDM, sus efectos ni el origen de PC/SPSR en ejecución. No se modifica
el traductor en este diagnóstico.

## Snapshot JVM quiescente con IRQ en curso

`bash java/check-irq-checkpoint-replay.sh` recompila dos variantes
GNU del fixture IRQ y elimina el cartucho antes de arrancar Java.
El huésped acepta una IRQ pendiente, pasa por su callback Thumb y
por diseño espera en el handler ARM a que VCOUNT vuelva al área
visible. En F1, ya fuera de `stepLogicFrame`, el PC todavía apunta
al bucle IRQ, el callback ya escribió su canario y el retorno
aún no sucedió. La prueba guarda ese estado diagnóstico con
`Headless.checkpoint`, continúa la JVM original y compara con
otra JVM que empieza sólo desde el snapshot.

Se exige que coincidan registros, los bancos SP/LR/SPSR y
FIQ/no-FIQ, CPSR/R15, IE/IF/IME, canarios, contador total y
despachos ARM/Thumb. Ambos caminos alcanzan la misma
primera entrada Thumb después de un único retorno IRQ en F2,
con la variante original o con Z invertido, y con IF ya
consumido. El siguiente VBlank sí vuelve a poner IF con IME=0
y no repite el retorno. Es una comparación del JVM contra
su ejecución continua, no una medición de hardware, captura
en mitad de una instrucción, ni un guardado Android de producción.

## Diagnóstico del tiempo de reanudación tras DMA HBlank a BG2X

`bash java/check-affine-hblank-dma-resume-oracle.sh /ruta/al/mgba_libretro.so`
construye doce guests ARM independientes, combinando destino fijo BG2X o
IWRAM con control desarmado, una y cuatro medias palabras más dos variantes de frontera de bloque. Cambiar el
destino conserva las instrucciones y direcciones del polling. Todos
miden el timer en la primera lectura que hace la CPU tras detectar
HBlank de la línea 16 y publican el IF de DMA0 y una lectura de la celda
IWRAM de control. El emisor Java usa perfil vacío y elimina la ROM antes
de ejecutar. La ruta experimental de RAM se prueba por separado del
default; no habilita la ruta experimental MMIO.

Se cambia en una sola instrucción, inmediatamente después del BEQ de
polling: NOP o rama ARM tomada a la instrucción siguiente. Conserva
direcciones y semántica del guest, pero la rama real tiene coste propio.
El traductor emite 5 bloques con NOP y 6 con rama.

| Motor (ambos destinos) | NOP: 0 / 1 / 4 | Rama: 0 / 1 / 4 | Δ 4−1 para NOP / rama |
| --- | --- | --- | --- |
| mGBA | 941 / 945 / 951 | 955 / 959 / 965 | 6 / 6 |
| Java AOT default | 1022 / 1022 / 1022 | 1048 / 1048 / 1048 | 0 / 0 |
| Java AOT, opt-in RAM temporizada | 1022 / 1022 / 1022 | 1048 / 1048 / 1048 | 0 / 0 |

El corte adicional sí cambia las lecturas absolutas, pero no recupera
la diferencia de DMA. No prueba que toda granularidad de bloques sea
irrelevante: sólo elimina este único corte como explicación suficiente.

En todos los casos IF de DMA0 fue 0, 0x100 y 0x100 respectivamente; IWRAM
publicó 0, 0x100 o 0x400 sólo cuando era destino. SHA-256 del núcleo de
referencia: `1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f`.

La comparación de interés es la diferencia **dentro** de cada motor. Los
valores absolutos incluyen fases de CPU/polling. La igualdad de la
diferencia entre destinos en mGBA no demuestra que todos los accesos MMIO
tengan el coste de RAM. El cero de Java incluso en el control RAM
temporizado, donde una prueba directa del reloj sí separa los beats,
impide usar esta medida para ajustar costes por destino sin aislar antes
el momento en que la CPU observa HBlank y DMA. No se observa el muestreo
por punto, la cronología de escrituras individuales, el renderer ni
hardware real. No se conserva el binario.

`java/check-hblank-dma-phase.sh` conserva la misma variante IWRAM sin
rama adicional y adelanta el reloj inicial JVM de 0 a 23 ciclos antes
de ejecutar el guest. El diferencial 4–1 sigue siendo 0 en las 24
fases del motor normal. Con RAM temporizada, es 6 en las fases 6–10,
decrece de 5 a 1 en las fases 11–15 y queda en 0 en las otras. La fase
natural (0) permite completar el DMA dentro del avance de un bloque
antes de que vuelva a observarlo la CPU. La prueba aísla el efecto del
muestreo en el prototipo, no demuestra paridad con mGBA en cada fase
ni propone modificar el reloj por defecto.

## Control de visibilidad DMA con checkpoints generados

`bash java/check-checkpoint-dma-visibility.sh` ejecuta **el mismo** programa
emitido en dos modos: despacho de bloque normal y checkpoint opt-in por
instrucción. Ambos habilitan DMA RAM temporizada y empiezan el bloque
ARM en ciclo de modelo 1004. El bloque contiene diez STR de palabra a una
celda IWRAM, seguido de BX a un bucle Thumb. DMA0 de HBlank escribe una o
cuatro medias palabras a la mitad baja de esa misma celda. Al entrar por
primera vez al Thumb, el bloque normal observa la última escritura DMA
(0x5a5a1111 o 0x5a5a4444), mientras el modo con checkpoint observa la
escritura de CPU que se retiró después de DMA (0x5a5a7777). El IF confirma
terminación en ambos. Sin DMA, o si se arma después del HBlank que cruza
el bloque, ambos conservan la última palabra de CPU en ese punto.

Esto demuestra un cambio en **orden observable** al abrir ventanas dentro
del bloque, no un modelo de ciclos ARM ni que el checkpoint admita los
LDRH y la rama condicional del guest de polling. Tampoco autoriza DMA MMIO,
repetición, cambios al runtime por defecto ni cronología de píxeles.
