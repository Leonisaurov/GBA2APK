# GBA2APK Fábrica

La fábrica es una aplicación distinta del APK que genera. Abre un `.gba`
desde Archivos, traduce sus bloques ARM/Thumb a clases Java, compila a DEX,
empaqueta una Activity con pantalla y controles, y firma el APK local.
El identificador del juego usa parte del SHA-256 de la ROM para que juegos
distintos se puedan instalar a la vez. La aplicación no pide permiso de red,
no instala APKs automáticamente y no depende de Termux.

## Teléfono

1. Abre **GBA2APK Fábrica** en Android 8.0 o posterior.
2. Para el primer intento, usa **Usar ROM de demostración**. Para una copia
   propia, usa **Elegir .gba**. El perfil opcional define destinos indirectos
   o código copiado a RAM. La demo, la revisión probada de Snek y FireRed en
   inglés Rev 1 seleccionan un perfil por SHA-256. FireRed eleva el
   presupuesto automáticamente y requiere Android 8.1 o posterior
   porque produce dos archivos DEX. El límite de bloques controla tiempo y memoria.
3. Marca **Intentar sin ROM en el APK (experimental)** si no quieres adjuntar
   el cartucho. No hay lista de admisión por juego. La fábrica traduce lo que
   reconoce y no vuelve al modo con ROM si el arranque falla.
4. Pulsa **Generar APK**. Antes de firmar, la fábrica intenta ejecutar ocho
   cuadros del DEX en un cargador de clases aislado, sin un emulador del
   teléfono. Si la prueba falla, muestra el error y no ofrece un APK nuevo.
5. Pulsa **Guardar APK** y elige un destino. Instala el resultado desde
   Archivos de forma explícita. Las claves de los juegos quedan en Android
   Keystore; borrar los datos de la fábrica puede impedir actualizar un
   juego firmado antes sin desinstalarlo.

El arranque probado no garantiza un juego completo. Las ROMs con saltos no
traducidos, rutinas de BIOS sin implementar, EEPROM u otros huecos pueden
fallar más adelante. El modo normal incluye la ROM original; el experimental
solo incluye código generado y, cuando corresponde, recursos convertidos.
En ambos modos, el código Java generado usa una implementación en Java del
hardware que este espera, no con una copia de su código fuente original.

## Construir y verificar desde Linux

Exporta `JAVA_HOME` y `ANDROID_HOME`. Requiere Bash, Python 3, Node.js, zip,
unzip, curl, Platform y Build Tools. La instalación inicial obtiene
dependencias con versión y SHA-256 fijados; el teléfono no las descarga.

```sh
export GBA2APK_FACTORY_DEPS="$PWD/factory-deps"
bash factory/build.sh fabrica.apk
bash factory/test.sh fabrica.apk demo-generada.apk
bash factory/test.sh fabrica.apk snek-generado.apk /ruta/snek.gba
GBA2APK_FACTORY_DETACHED=1 bash factory/test.sh fabrica.apk demo-sin-rom.apk
bash factory/check-detached.sh fabrica.apk
```

El test extrae el mismo paquete de compilación del APK de la fábrica, genera
y prueba las clases en la JVM, verifica la firma del APK nuevo y compara
sus recursos con la ROM de entrada. En modo sin ROM comprueba una lista
estricta de entradas permitidas. La batería de regresión prueba además
entradas nuevas sin perfil, copias de inicialización y puentes entre ARM y
Thumb sin cartucho. También comprueba que se rechace una lectura sin traducir.
No arranca Android. En un teléfono la
fábrica usa el cargador DEX de Android y Android Keystore, que también
requieren verificación allí. El APK de la fábrica y los de salida no contienen
bibliotecas NDK. A diferencia de `apkc`, el dispositivo no necesita un JDK
completo ni ejecutar un AAPT binario: el manifiesto base se enlaza al construir
la fábrica, y el teléfono ejecuta ECJ, Rhino, D8 y el firmador como bibliotecas.

`bash factory/check-parity.sh fabrica.apk juego.gba perfil.json límite`
compara todas las clases Java emitidas por el compilador de la fábrica con
las de Node. `GBA2APK_FACTORY_REPLAY` permite que `factory/test.sh` confirme
cuadros del juego ya compilado con ECJ, antes de firmar su APK.
Los guiones de FireRed están en `java/tests/profiles/firered-*-replay.txt`.
Para probar el guardado entre procesos, ejecuta primero el de partida nueva
con `GBA2APK_FACTORY_REPLAY_OUTPUT_SAVE=/ruta/local.sav` y luego el de
continuación en otro proceso con `GBA2APK_FACTORY_REPLAY_INPUT_SAVE=/ruta/local.sav`.

Dependencias: [ECJ](https://www.eclipse.org/jdt/), [Rhino](https://mozilla.github.io/rhino/),
[D8](https://developer.android.com/tools/d8) y [apksig](https://android.googlesource.com/platform/tools/apksig/).
GBA2APK y esta fábrica no incluyen FireRed, Celeste ni Snek.

### 0.1.1: datos del compilador incluidos

El APK incluye los archivos de idioma y las tablas del compilador como
recursos de Java. La prueba de Linux usa por defecto `es_US` y toma esos
recursos del APK firmado, no de los JAR de dependencias. Se puede cambiar el
idioma del test con `GBA2APK_TEST_LANGUAGE` y `GBA2APK_TEST_COUNTRY`.

### 0.1.2: perfil de arranque de FireRed

La fábrica selecciona el perfil FireRed Rev 1 cuando coinciden el código
`BPRE`, la revisión, el tamaño y la firma de la rutina de arranque en la ROM.
El perfil indica que la rutina ARM de `0x08000248` se copia a `0x03003580`;
la traducción incluye la entrada en RAM incluso cuando no hay una llamada
ROM directa. Un perfil que el usuario elija manualmente sigue teniendo
prioridad. Para probar una entrada IWRAM sintética sin la ROM comercial:
`bash java/check-iwram.sh`. Esto no certifica el arranque completo de FireRed.

### Prueba del contrato del compilador sin SDK

`bash factory/check-compiler-contract.sh` usa los mismos archivos que se
empaquetan en la Fábrica. Compara el Java que emite el shim con el de Node
para los fixtures sintéticos y prueba las listas de entradas y salidas de
la Fábrica en la JVM. No ejecuta Rhino ni genera, firma o instala un APK.
