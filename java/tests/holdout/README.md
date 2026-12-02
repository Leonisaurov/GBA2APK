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
