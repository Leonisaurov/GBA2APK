# GBA2APK Fábrica 0.1.3

Conversor Android de GBA a Java y DEX, sin conexión. Esta carpeta contiene
las fuentes del backend Java, la fábrica para Android y sus pruebas. No
incluye BIOS, ROMs comerciales, archivos de guardado, claves de firma ni
binarios de dependencias.

- [Construir y verificar la fábrica](factory/README.md)
- [Backend Java y banco JVM sin emulador](java/README.md)
- [Pendientes de las apps generadas: estados y enlace local](ROADMAP.md)

El perfil exacto de FireRed se selecciona por hash. No es un certificado
de compatibilidad de toda la aventura ni de otras ediciones.

## Detección experimental de código copiado a RAM

En Node, esta opción analiza desde el arranque un patrón de código Thumb
instalado en RAM por dos transferencias DMA3. No requiere un perfil de juego
ni direcciones proporcionadas a mano:

```sh
node tools/recompiler.js entrada.gba 160 --profile tools/profile-empty.json \
  --java-dir salida-java-nueva --no-cartridge --prove-rooted-fragmented-wram
```

Usa una ROM propia o autorizada. La salida debe ser un directorio que todavía
no exista, con un directorio padre existente. El presupuesto va de 1 a 256
bloques. No es una opción de la Fábrica de Android ni genera una APK por sí
sola.

`[rooted-wram] additive` indica que se añadieron bloques Java pretraducidos y
que se preservaron los bloques que ya generaba el traductor. Otro estado
indica que la prueba no autorizó el cambio: si la traducción base terminó,
se publica esa salida intacta. Un código de salida cero por sí solo no
confirma que se haya traducido el código copiado a RAM.

Los casos se verifican con el arnés antes de usar juegos como pruebas de
aceptación. El comando siguiente comprueba cuatro recorridos en Java sin ROM
y que una escritura posterior en la misma RAM invalide el bloque afectado:

```sh
node tools/tests/wram-fragmented-runtime.js --production-cli
```

Esta prueba no certifica otros patrones de copia a RAM, código generado
durante la partida, compatibilidad universal ni instalación en Android.
