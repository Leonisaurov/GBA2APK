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
   o código copiado a RAM para diagnóstico. Por defecto se usa un perfil
   vacío para cualquier título; no hay ajustes por SHA-256, código del
   cartucho o nombre del juego. El límite de bloques controla tiempo y memoria.
3. **Generar sin incluir la ROM (experimental)** viene marcado. La fábrica
   traduce lo que reconoce y no vuelve al modo con ROM si el arranque falla.
   Los resultados con varios DEX necesitan Android 8.1 o posterior.
4. Pulsa **Generar APK**. Antes de firmar, la fábrica intenta ejecutar ocho
   cuadros del DEX en un cargador de clases aislado, sin un emulador del
   teléfono. Si la prueba falla, muestra el error y no ofrece un APK nuevo.
5. Pulsa **Guardar APK** y elige un destino. Instala el resultado desde
   Archivos de forma explícita. Las claves de los juegos quedan en Android
   Keystore; borrar los datos de la fábrica puede impedir actualizar un
   juego firmado antes sin desinstalarlo.

El arranque probado no garantiza un juego completo. Las ROMs con saltos no
traducidos, rutinas de BIOS sin implementar, EEPROM u otros huecos pueden
fallar más adelante. La salida por defecto solo incluye código generado y,
cuando corresponde, recursos convertidos. Quitar la marca incluye la ROM
original y no prueba el resultado autónomo de GBA2APK.
En ambos modos, las instrucciones se traducen de antemano. La salida
autónoma no lleva un intérprete ARM/Thumb: su despacho elige métodos Java
ya emitidos. Conservar registros y efectos del GBA en Java no equivale a
reconstruir el código fuente original ni a recuperar la lógica del juego
en términos de Android; las transformaciones de mayor nivel se prueban
por separado.

En modo sin ROM, `Factory.prepare` produce un conjunto temporal de
fuentes Java, recursos ya convertidos y entradas de build de Android. Al
terminar, cierra las entradas y retira el traductor y el perfil del área
de trabajo. `Factory.buildPrepared` recibe solo ese resultado preparado,
lo compila, exige la prueba de arranque y firma. El resultado intermedio
todavía no se exporta fuera de esa sesión.

## Construir y verificar desde Linux

Exporta `JAVA_HOME` y `ANDROID_HOME`. Requiere Bash, Python 3, Node.js, zip,
unzip, curl, Platform y Build Tools. La instalación inicial obtiene
dependencias con versión y SHA-256 fijados; el teléfono no las descarga.
La preparación de la fábrica convierte la sintaxis spread del traductor a
una forma compatible con Rhino usando Babel durante el build. Babel no
se empaqueta ni se ejecuta en el teléfono, ni procesa la ROM.

```sh
export GBA2APK_FACTORY_DEPS="$PWD/factory-deps"
bash factory/build.sh fabrica.apk
bash factory/test.sh fabrica.apk demo-generada.apk
bash factory/test.sh fabrica.apk snek-generado.apk /ruta/snek.gba
GBA2APK_FACTORY_DETACHED=1 bash factory/test.sh fabrica.apk demo-sin-rom.apk
bash factory/check-detached.sh fabrica.apk
bash factory/check-detached.sh --fixtures-only  # Sin SDK: solo generar los casos sintéticos
```

`--fixtures-only` ejecuta todos los generadores sintéticos y comprueba que
estén presentes las mismas entradas positivas y negativa de la batería.
No usa la Fábrica ni comprueba APK. Omítelo para ejecutar la prueba de
conversión, firma y rechazo de lecturas sin traducir.

El test extrae el mismo paquete de compilación del APK de la fábrica, genera
y prueba las clases en la JVM, verifica la firma del APK nuevo y compara
sus recursos con la ROM de entrada. En modo sin ROM comprueba una lista
estricta de entradas permitidas y borra las copias de la ROM y del
paquete traductor antes de compilar. La batería de regresión prueba además
entradas nuevas sin perfil, copias de inicialización y puentes entre ARM y
Thumb sin cartucho. También comprueba que se rechace una lectura sin traducir.
El test inspecciona además los manifiestos binarios de ambos APK con
`aapt2`: permisos de Link, límites de SDK, actividad lanzadora y política
de copias. No arranca Android ni prueba que el sistema conceda permisos,
que ART reaccione igual al cargador aislado de la JVM o que el hardware
negocie Bluetooth y USB. No se necesitan teléfonos para repetir el arnés. El APK de la fábrica y los de salida no contienen
bibliotecas NDK. A diferencia de `apkc`, el dispositivo no necesita un JDK
completo ni ejecutar un AAPT binario: el manifiesto base se enlaza al construir
la fábrica, y el teléfono ejecuta ECJ, Rhino, D8 y el firmador como bibliotecas.

`GBA2APK_FACTORY_DETACHED=1 bash factory/check-parity.sh fabrica.apk juego.gba - límite`
compara todas las clases Java emitidas por el compilador de la fábrica con
las de Node, sin cargar un perfil en ninguno. Para diagnóstico se puede
dar un `perfil.json` explícito en vez de `-`. En la prueba que firma el APK,
`GBA2APK_FACTORY_PROFILE_FILE` permite seleccionar uno de forma explícita.
`GBA2APK_FACTORY_REPLAY` permite que `factory/test.sh` confirme
cuadros del juego ya compilado con ECJ, antes de firmar su APK.
Los guiones de FireRed están en `java/tests/profiles/firered-*-replay.txt`.
Para probar el guardado entre procesos, ejecuta primero el de partida nueva
con `GBA2APK_FACTORY_REPLAY_OUTPUT_SAVE=/ruta/local.sav` y luego el de
continuación en otro proceso con `GBA2APK_FACTORY_REPLAY_INPUT_SAVE=/ruta/local.sav`.

Para probar otro cartucho **sintético**, usa `GBA2APK_FACTORY_DETACHED=1` y
`GBA2APK_FACTORY_SYNTHETIC_MANIFEST=/ruta/local.json` con una ROM explícita.
El manifiesto declara `romLength` (hasta 65536), `inputSHA256`, `markerOffset`
y `markerSHA256`, el hash de una marca única que ocupa 64 bytes. La prueba
verifica los hashes y busca la marca en todas las entradas descomprimidas,
independientemente de su nombre. Que no aparezca la marca no es una prueba de
que no haya otros datos de cartucho en otro formato.
La muestra de guardado y dos recursos se genera con
`node tools/tests/cold-game-save.js /ruta/muestra.gba /ruta/muestra.json`;
`bash java/check-cold-game-save.sh --resources` confirma sus píxeles y el
guardado en procesos JVM independientes antes de usarla con la fábrica.

Dependencias: [ECJ](https://www.eclipse.org/jdt/), [Rhino](https://mozilla.github.io/rhino/),
[D8](https://developer.android.com/tools/d8) y [apksig](https://android.googlesource.com/platform/tools/apksig/).
GBA2APK y esta fábrica no incluyen FireRed, Celeste ni Snek.

### 0.1.1: datos del compilador incluidos

El APK incluye los archivos de idioma y las tablas del compilador como
recursos de Java. La prueba de Linux usa por defecto `es_US` y toma esos
recursos del APK firmado, no de los JAR de dependencias. Se puede cambiar el
idioma del test con `GBA2APK_TEST_LANGUAGE` y `GBA2APK_TEST_COUNTRY`.

### Prueba del contrato del compilador sin SDK

`bash factory/check-compiler-contract.sh` usa los mismos archivos que se
empaquetan en la Fábrica. Compara el Java que emite el shim con el de Node
para los fixtures sintéticos y prueba las listas de entradas y salidas de
la Fábrica en la JVM. No ejecuta Rhino ni genera, firma o instala un APK.

### Compilar la Fábrica con apkc

`factory/build.sh` prefiere **apkc** cuando está en el PATH o se proporciona
`GBA2APK_APKC_BIN`. Si no está instalado, sigue disponible el camino SDK; usa
`--backend sdk` para forzarlo. Pide `--backend apkc` para exigir el backend:
un fallo de apkc no se sustituye silenciosamente por el SDK.

```sh
export JAVA_HOME=/ruta/al/jdk
export ANDROID_HOME=/ruta/al/sdk
export GBA2APK_APKC_BIN=/ruta/a/apkc
bash factory/build.sh --backend apkc fabrica.apk
GBA2APK_FACTORY_DETACHED=1 bash factory/test.sh fabrica.apk juego-sintetico.apk
```

La referencia de compatibilidad es el [fork de Leonisaurov fijado a e7bfd01](https://github.com/Leonisaurov/apkc/tree/e7bfd01bdd76f829fe6a714dabb0749298efb629).
Si se compila desde código, requiere Go 1.24 o superior; ejecutar el binario
no requiere Go. La ruta usa un SDK con la misma API en Platform y Build Tools.
`ANDROID_JAR` y `BUILD_TOOLS_DIR` permiten elegir el par; se prepara una vista
temporal para que apkc no elija otra instalación por orden de versión.

- apkc dirige javac, D8, AAPT2 y el empaquetado del APK de la **Fábrica**.
  No elimina el JDK (se probó con JDK 21) ni las herramientas del SDK, no añade Gradle y no
  requiere `apkc-deps` ni NDK para este proyecto.
- Compartimos la preparación del traductor y conservamos sus recursos Java
  (mensajes y datos de ECJ, Rhino y R8). Se añaden al APK resultante antes
  de alinearlo y firmarlo nuevamente con las herramientas del SDK. No
  se modifica el fork de apkc ni se usa la clave pública de Termux.
- Dentro de la aplicación no cambia el flujo: no se instala el binario
  apkc en Android. La Fábrica genera el juego con su traductor, ECJ, D8 y
  la firma integrada. El juego autónomo no requiere apkc ni la ROM.
- apkc puede repartir las dependencias de la Fábrica en otro DEX. Eso no
  cambia el mínimo declarado ni el número de DEX del juego hijo. Tanto
  arranque de la aplicación en ART como instalación quedan fuera de la
  prueba de host; [registro de evidencia](../java/ANDROID-VALIDATION.md).

La compilación directa de diagnóstico también admite `java/build-apk.sh
--backend apkc --demo salida.apk`. Esa ruta histórica conserva la ROM
sintética para diagnóstico; no equivale al juego autónomo de la Fábrica.

Para comparar dos compilaciones de la misma revisión, ejecuta la prueba del
juego sintético con ambas Fábricas y luego:

    bash factory/check-backend-parity.sh /ruta/al/build-tools \
      fabrica-apkc.apk fabrica-sdk.apk juego-apkc.apk juego-sdk.apk

Comprueba firmas, manifiestos, clases clave y datos del traductor, incluidos
los recursos internos de Java. Los juegos de prueba deben contener las mismas
entradas con el mismo contenido, aunque el ZIP y la clave de prueba difieran.
