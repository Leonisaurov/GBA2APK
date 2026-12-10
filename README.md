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
aceptación. El comando siguiente comprueba doce recorridos en Java sin ROM:
la llamada Thumb puede llegar
entera en un fragmento o repartida entre dos. Una escritura posterior en
cualquiera de las dos mitades invalida el bloque afectado:

```sh
node tools/tests/wram-fragmented-runtime.js --production-cli
```

Esta prueba no certifica otros patrones de copia a RAM, código generado
durante la partida, compatibilidad universal ni instalación en Android.

## Cobertura por familias, no por juegos

La [matriz de cobertura](tools/coverage-matrix.json) organiza pruebas del
traductor por familias. Distingue el descubrimiento de destinos, la propiedad
de datos de ROM, el código copiado a RAM y el DMA de video, incluido guardar y
restaurar entre cuadros. Una prueba puede aportar evidencia a más de una familia.

```sh
node tools/coverage-suite.js --availability
node tools/coverage-suite.js --quick evidencia.json
node tools/coverage-evidence.js evidencia.json --verify-current
```

El primer comando solo lista las pruebas, no las ejecuta. Usa `--full`
para incluir las pruebas largas con Java y el arnés. El informe separa las
pruebas aprobadas, fallidas y no ejecutadas. Una prueba aprobada no certifica
la familia completa, un juego completo ni una APK instalada en Android.

## Copias de datos de BIOS con origen comprobado

La CLI Node también puede traducir copias incrementales `CpuFastSet` de ROM a
WRAM. El análisis experimental parte del arranque, exige un flujo cerrado en
su modelo y descarta cualquier candidato que se mezcle con código o literales:

```sh
node tools/recompiler.js entrada.gba 96 --profile tools/profile-empty.json \
  --no-cartridge --java-dir salida-java-nueva --audit informe-nuevo.json \
  --typed-rooted-bios-fastset-copy
```

Usa un presupuesto de 1 a 256 bloques. El campo `typedRootedBiosFastSetCopy`
del informe distingue los sitios traducidos de las pruebas inconclusas. Una
prueba inconclusa deja el Java base intacto. En ARM se conserva la condición
original: cuando es falsa no se lee ni se escribe la copia. Esta opción no habilita código
ejecutable en WRAM, no está integrada en Fábrica y no demuestra compatibilidad
con todos los patrones de BIOS.


## Diagnóstico general del traductor

Con `--audit-rooted-rom-cfg` activado al generar un informe de auditoría, ejecuta
`node tools/aot-frontier-summary.js informe-nuevo.json`. El informe agrupa todos
los puntos sin resolver por causa y por modo ARM/Thumb, no solo los ejemplos
visibles. Separa el presupuesto de emisión del límite del propio análisis.
El inventario es estático y no certifica ejecución ni autoriza clasificar
regiones como código o recursos. La búsqueda normal de bloques Thumb reconoce
`MOV Rd, PC` como origen de una dirección incluso cuando no empieza en un límite
de palabra; el salto conserva su cálculo dinámico en el Java generado.

La BIOS Java modela las escrituras comunes a SIOCNT, RCNT y al registro de
envío de `RegisterRamReset` bit 5. Sigue la misma ruta de salida del modo
multijugador que una escritura normal; no cubre JoyBus ni demuestra paridad
eléctrica con consolas físicas.
