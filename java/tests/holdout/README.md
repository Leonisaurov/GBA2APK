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
