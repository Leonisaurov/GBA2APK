# Fronteras generales de traducción AOT

Auditoría del código en 17b0141. Los casos siguientes no requieren recorrer
juegos ni conservar el cartucho al ejecutar. «No demostrado» no significa que
una instrucción carezca de traducción en todas las rutas: puede ser un problema
de localización de código, destino, instalación, contexto o recursos.

| Orden | Frontera y ruta actual | Prueba de admisión y controles |
| --- | --- | --- |
| 1 | **Flujo indirecto con predicado o con más de un predecesor.** `armFlow` separa salto incondicional de la caída; sus predicados no prueban el PC de destino. El nuevo campo de auditoría conserva por separado rama potencial y retorno. `local-arm-dispatch.js`, `local-thumb-dispatch.js` y las pruebas locales de pila resuelven corredores reconocidos, no una propagación global de punteros. | Generar un diamante en dos disposiciones independientes: ambos productores brindan punteros cerrados, después un tercero no dominado o sobrescrito. Verificar casos predicado cierto/falso, modo ARM/Thumb de la dirección y que el alternativo abierto no se convierta en arista probada. `java/check-static-audit.sh` cubre la distinción de conteo, no prueba el destino. |
| 2 | **Código instalado y sus entradas.** `cpuset-bank-audit.js` y `crt-resource-audit.js` reconocen productores de copia y subconjuntos de flujo. La corrección de LDM vacío demuestra que admisión de opcode en `arm.js` no implica que el clasificador de copia reconozca su efecto PC. Copias fragmentadas, salida fuera del tramo e instalaciones mutuamente excluyentes necesitan sus propias demostraciones. | Mismo programa mínimo ARM/Thumb en ROM, IWRAM y EWRAM; traslado de dos tramos y dos entradas. Cambiar anchura/último byte/orden, alias y sobrescritura del inicio o medio mediante CPU y DMA. Un tramo aislado probado no autoriza vecinos, literal ni segundo banco con otro origen. Control añadido: LDM vacío con 8 bases, dos reubicaciones y listas no vacías. |
| 3 | **Semántica ARM/Thumb compartida entre rutas.** `arm.js` emite instrucciones; la salida de bloques ARM llama `Game.jblock`; las transferencias que escriben PC y cambian modo requieren que análisis y runtime coincidan. La matriz ISA mide carga, alineación, flags, bancos, retornos y pruebas parciales de listas. No agota ARM ni verifica cronología de accesos. | Ampliar `java/check-arm-block-runtime-parity.sh` con mismas formas de carga, predicado, alias y PC en entrada directa y RAM instalada; cruzar lista vacía, LDR/H/SH desalineados, shifts 0/31/32/33/255 y modos con/sin SPSR. Dejar separados oráculo de registros final y traza por acceso de bus; comprobar que una instrucción inhibida no efectúe ningún acceso. |
| 4 | **Prueba de recurso en varios sitios y contextos.** `bios-visual-lowering.js` ya tiene codecs para BIOS y algunas pruebas de tuplas por rama o helper; descargar correctamente la carga no demuestra que todos sus consumidores/longitudes/destinos se conozcan. `guarded-memory.js` conserva la lectura original cuando el guardia no coincide; el modo desligado debe rechazarla determinísticamente si no hay otra representación probada. | Dos compresiones equivalentes y dos disposiciones del productor, seleccionar una rama poco frecuente forzada por un fixture. Casos retenidos: fuente cortada, entrada alternativa en medio, solapamiento con literal o instrucciones, longitud que rebasa destino, alias de destino y consumidor con anchura incorrecta. Comparar bytes/píxeles y efectos fuera del recurso; denegar lecturas vecinas, no copiar intervalos de ROM. |
| 5 | **Distinguir desconocido de no alcanzado.** `translation-audit.js` cuenta grafo ROM y algunos sitios emitidos; las aristas relift no se auditan como si fueran ROM, y los bancos comprobados tienen su informe propio. Un informe sin fallos de un recorrido no cubre callback, resto de bancos ni datos sin clasificar. | Construir un cuadro por ROM, relift y banco instalado, con raíces identificadas y cada frontera clasificada como estática cerrada, predicada abierta, retorno convencional, instalación no probada, ambigüedad código/datos o recurso no probado. Ensayar banco no instalado, callback sin raíz y agotamiento de presupuesto; los tres deben tener etiquetas diferentes, no «compatible». |

## Aceptación mínima

- Positivo y control negativo por familia; al menos un holdout con disposición,
  registros o instrucciones equivalentes distintos del ejemplo que motivó la regla.
- La raíz, modo, aristas y bytes autorizados se comprueban durante la traducción.
  En Java se verifican procedencia/estado vivo y se conserva la semántica original;
  no se decodifican opcodes ni se amplían permisos por haber alcanzado un cuadro.
- Publicar por separado admisión estática, equivalencia del efecto, funcionamiento
  sin ROM y resultado de dispositivos. `node tools/check-isa-inventory.js --plan`
  lista pruebas sin ejecutarlas. Una ejecución de título es un holdout de
  integración, no una métrica exhaustiva de arquitectura.

## Cómo leer el límite de bloques

`budgetReached` no explica por qué falta una clave. El informe distingue
`budgetTruncatedDirectTargets` (arista directa con origen, ISA y fase
registrados cuando quedó pendiente, aún sin emitir), `rejectedDecoderTargets`
(la primera instrucción no se tradujo), y `unclassifiedMissingEdges` (sin
causa demostrada). El segundo también figura en `unloweredSites`.
El frente global `coverage.directBudgetFrontier` además incluye orígenes
emitidos fuera del grafo de entrada. No contabiliza raíces sueltas de un
perfil ni punteros especulativos como destinos directos.

`bash java/check-pointer-budget-order.sh` muestra dos situaciones distintas:
la llamada alcanzable por aristas estáticas desde la entrada se emite antes
del rastreo de punteros; un callback cuyo origen WRAM no está demostrado
puede quedar sin emitir al invertir sólo el orden de los punteros
especulativos. Tras descubrir una raíz especulativa, el compilador ya
recorre sus aristas directas antes de tomar el siguiente puntero.
No cambiar la prioridad global para dar preferencia a un candidato crudo.
Una regla futura sólo debe promover un destino si demuestra el productor,
el consumidor, la misma palabra, ausencia de sobrescritura/otras entradas
y el modo; se mantendrían primero las reservas IRQ y de reubicación
existentes. Este holdout no introduce esa nueva prueba de procedencia.

## Separar cartucho, alias y bancos probados

`coverage.codeDomains` separa sitios de la entrada del cartucho, bloques
clonados con reubicación y sitios emitidos de bancos con instalación
vigilada. Un alias conserva su referencia al bloque original, pero sus
aristas originales no se cuentan como destinos RAM comprobados.
En los bancos, `missingStaticCandidates` cuenta destinos estáticos
candidatos que aún no tienen clave emitida (incluye posibles retornos de
llamadas, no solo destinos de salto). Las transferencias indirectas con
guardia se cuentan aparte; esa guardia no demuestra que el juego recorra
el sitio. El informe no certifica si un banco llegó a instalarse en vivo.

## Puentes de llamada por registro (ARMv4T)

El compilador ya conserva la llamada Thumb al puente `BX Rn` cuando el
llamador calcula un destino constante y la secuencia original permite probarlo.
Se mantienen la instrucción de llamada y el cambio de modo originales. El
análisis no captura los destinos que pudiera suministrar otro llamador,
ni le concede acceso al literal o a los datos cercanos.

`node tools/tests/thumb-call-via-register.js --jvm` prueba dos programas
desligados: Thumb→Thumb y Thumb→ARM, en dos disposiciones, incluida la vuelta
nativa. Los casos negativos rechazan, entre otros, registros alterados,
puentes opacos y solapamientos.

En RAM, identificar el destino y la copia que lo instala no basta. Una entrada
adicional solo se incorpora cuando su propio grafo es compatible con los otros
puntos de entrada y con los límites de código y literales del banco. El
inventario debe distinguir ese rechazo de un destino que el presupuesto no
alcanzó y de un retorno convencional que no añade código.

## Qué mide la fábrica sin Android

`bash factory/check-module-closure.sh` comprueba que los módulos del adaptador,
los archivos empaquetados y las salidas Java declaradas estén de acuerdo.
`bash factory/check-detached.sh --fixtures-only` construye y verifica las
76 entradas sintéticas positivas y el control que debe fallar. No convierte
ni firma APK en ese modo; la ruta con una APK de la fábrica es una prueba
distinta.

### Regresión sintética: continuaciones y retornos dentro de un banco

`node tools/tests/cpuset-closure-boundary.js` comprueba dos ubicaciones de
un puente Thumb→ARM y dos ubicaciones de un epílogo que restaura registros
altos. Un bucle cerrado dentro del banco sí permite descartar la
continuación de una llamada. Una salida mediante un puente con destino
fijo fuera del banco sigue sin probar que la llamada no retorne, aunque
ese ejemplo sintético contenga un bucle terminal en el destino. Una
variante que sí puede retornar debe conservar su continuación y detectar
el choque con el literal. No se aprueban las rutas externas eliminando
la continuación.

Por separado, un marco sintético con ramas y registros altos permite
reconocer el enlace entrante de la función cuando ambos caminos lo
conservan. Sobrescribir su ranura o entrar después del guardado invalida
esa prueba. El test verifica los análisis de código fuente, no la
instalación real en RAM, la ejecución del APK ni la jugabilidad.

## Probar una familia sin jugar la ROM

Usa un fixture propio, sintético o redistribuible. Genera Java desligado con
un perfil vacío y un presupuesto explícito. Mantén el informe y el Java
generado fuera de Git:

```sh
result=$(mktemp -d)
node tools/recompiler.js /ruta/a/fixture.gba 1500 \
  --java-dir "$result/generated" --no-cartridge \
  --profile tools/profile-empty.json --audit "$result/audit.json" \
  --audit-rooted-rom-cfg
```

- `findings` y `coverage.missingRoutes` distinguen destinos que no se emitieron
  por presupuesto, por rechazo del decodificador o por causa no clasificada.
  `codeDiscovery.rootedRomCfg` analiza desde la cabecera original: una ruta o
  retorno indeterminado **no** es un permiso para asumir que es válido o
  que no existe.
- `node tools/aot-frontier-summary.js "$result/audit.json"` ordena las
  familias de saltos indirectos y separa el límite real de bloques de otras
  fronteras. Cuando se activa el planificador optativo, separa su cupo,
  los intentos usados y las admisiones por clase; una muestra pendiente
  no es el total de destinos omitidos ni cuenta bloques desplazados. Cero rutas directas faltantes no significa que todos los datos
  de arranque estén materializados ni que la ROM pueda ejecutarse.
- Para un fallo en Java sin ROM, `node tools/classify-detached-stop.js JVM.log AUDIT.json`
  combina el registro con la auditoría de esa misma compilación. Distingue
  una lectura de cartucho de un bloque faltante y solo atribuye el fallo al
  presupuesto si coincide la clave ARM/Thumb exacta. No copia el historial
  ni imprime bytes del estado de memoria.
  La ejecución normal tampoco vuelca bytes de IWRAM al fallar. El arnés
  permite activarlo explícitamente para diagnóstico local; el perfilador
  consume ese volcado sin reenviarlo a la consola.
- Si falta un destino de `BL` Thumb, `node tools/audit-emitted-thumb-calls.js ROM JAVA_DIR AUDIT.json`
  verifica ambos semicomandos y la huella de la ROM contra el Java emitido.
  No toma la ausencia de un destino en una muestra como prueba de que el
  decodificador lo rechazó.
- `node tools/check-detached-dispatch-delta.js BASELINE CANDIDATO --exact-blocks --exact-ancillary`
  verifica bloques conservados, sus costos y Java auxiliar. Una adición de
  bloques puede cambiar legítimamente `Program.java`; revisa ese cambio antes
  de aceptar la diferencia. La comparación no ejecuta el juego.
- `node tools/check-typed-rom-claims.js ROM WITNESS.json DETACHED_JAVA` acepta
  un testigo explícito de intervalos/propietarios y rutas en el formato de
  `emitted-rom-provenance-interval.js` (versionado y vinculado al SHA-256 de la
  ROM). Los ejemplos truncados de la auditoría no son ese testigo. La salida
  local no concede admisión de código ni de recursos.
- `node tools/coverage-suite.js --availability` inventaría las entradas de
  prueba. Si generaste un informe con `--quick` o `--full` en un archivo
  fuera del árbol, `node tools/coverage-evidence.js INFORME --verify-current`
  confirma huella de fuentes y contexto de herramientas. Una huella igual
  no autentica el informe ni certifica toda una arquitectura.

En la CLI Node con un perfil explícitamente vacío, el reconocimiento del
IRQ ARM proveniente del BIOS está activo por defecto. Solo añade el
manejador si conserva los bloques emitidos antes y queda presupuesto.
Compara contra `--no-reserve-rom-arm-irq` para verificar retención. Factory también activa la prueba con perfil
vacío si ve un literal alineado del vector BIOS, pero ese indicio no
autoriza nada por sí solo: se exige la misma reserva comprobada.

Mantén separadas las pruebas estáticas, la ejecución JVM sin cartucho, los
resultados de ROMs independientes y la firma de una APK sintética. Para la
última, `factory/ci/check-host-signed-synthetic.sh --preflight` solo valida la
presencia de herramientas. El flujo optativo de host ejecuta la firma con
una clave temporal; no ejecuta ART ni publica la APK.

La opción de CLI `--typed-thumb-backward-bios-copy` traduce copias inversas

Thumb de 4, 8, 12 o 16 bytes cuando un recurso BIOS emitido e independiente

acredita todo el origen. Requiere `--bios-visual`, Java sin cartucho, un perfil

vacío y auditoría. No admite destinos ejecutables nuevos ni cambia la Fábrica

o la configuración predeterminada. Los casos sin prueba conservan el código

original; este alcance no demuestra todos los productores de recursos.

La opción `--audit-rooted-derived-loads` (junto con `--audit-rooted-rom-cfg`)
diagnostica lectores de palabras alineadas de ROM canónica: ARM LDR inmediato
sin writeback, incluyendo destino PC que conserva modo ARM, y Thumb LDR
inmediato con base conocida. No concede propiedad al dato ni destinos
ejecutables. Una ruta con base desconocida se conserva como abierta; lecturas
desalineadas y espejos no se infieren. Este modo no cambia la salida Java
ni se usa como prueba para la admisión de otros módulos.

`--audit-rooted-sparse-inventory` se combina con `--audit-rooted-rom-cfg`.
Indexa los límites posibles de cada bloque y examina las instrucciones cuando
una ruta raíz llega a esa zona. El conteo del modo `root-demand` describe
sitios examinados, no todo el cartucho. El tope de sitios sigue igual;
agotarlo se reporta como indeterminado. No modifica la salida Java, el modo
predeterminado ni la evidencia que usa la traducción para admitir código.

En el CLI de Node, `--closed-thumb-startup-recovery CANDIDATE_DIR`
prueba la recuperación de una sola rutina Thumb `BX LR` en imágenes de
arranque pequeñas y completamente clasificadas. Requiere un límite explícito
de 1–256 bloques, `--no-cartridge`, `--profile` vacío, `--audit` con archivo
nuevo, y directorios hermanos separados para `--java-dir` y la salida candidata.
No altera el resultado de `--java-dir`: la salida adicional aparece solo si
el bloque fue diferido por el límite y se verifica la conservación exacta de
lo ya traducido. No se habilita por defecto ni en la Fábrica.

### Copias inicializadas de arranque: tres pruebas, no firmas de juego

Una instrucción decodificada no garantiza que la copia pueda ejecutarse sin
cartucho. La prueba debe separar tres estados:

| Estado | Evidencia necesaria |
| --- | --- |
| Forma de la copia confirmada | Entrada y retroceso cerrados, decremento igual al avance y mismas palabras leídas y escritas. |
| Origen materializable | Procedencia independiente para el intervalo completo; un literal que apunta a ROM no reclama esos datos. |
| Ejecución confirmada | Java sin cartucho; copia exacta, memoria vecina intacta y efectos originales sobre registros, banderas y control. |

`node tools/tests/thumb-counted-multiple-copy.js` comprueba las dos primeras
condiciones para una familia Thumb con una lista variable de registros en
`LDMIA/STMIA` y un contador exacto. El diagnóstico exige recibir el conjunto
completo de predecesores y la procedencia del origen de otras fuentes; no los
certifica ni los deduce de la propia lectura. Un caso con origen desconocido,
entrada alternativa, cola sin modelar o conflicto de intervalos se rechaza.
El módulo no cambia el Java ni autoriza código en RAM. Las ROMs de juegos
siguen siendo evidencia de aceptación, no firmas que decidan la traducción.

El diagnóstico ARM complementario distingue copias por byte o palabra con
postincremento y copias por bloques `LDMIA/STMIA`. Contrasta el contador
y el salto de vuelta con el avance efectivo. El validador de roles de bytes
contrasta código/literales con un mapa de datos independiente, ligado al hash
y a los bytes originales. Ni reconoce por sí solo quién produjo ese mapa ni
trata como datos cualquier dirección mencionada en un literal.

No se debe aplicar una traducción parcial al bucle: acreditar un prefijo
no acredita la última iteración. Las pruebas del intervalo completo
incluyen caminos alternos, último byte protegido y conflicto de propietario.

`node tools/tests/closed-thumb-crt-copy.js` prueba el adaptador en los
sitios reales de emisión del compilador mediante un gancho exclusivo del
arnés. Dos copias completas funcionan en JVM sin cartucho; una prueba
independiente comprueba que las dos apariciones emitidas del mismo lector
cambien juntas o queden intactas. Esto no es una opción de la CLI oficial.
Antes de habilitarla hay que obtener evidencia de los datos por una vía
independiente y resolver los falsos candidatos a código del escaneo de
punteros sin quitar ninguna entrada auténtica.

`--closed-startup-data-fence EVIDENCE_JSON` es un filtro experimental de
Node, no una opción de Factory. Se usa con `--no-cartridge`, `--profile`
vacío, `--java-dir`, `--audit` y un presupuesto de 1–256. Solo considera
imágenes pequeñas (hasta 4 KiB) cuyo arranque ARM/Thumb cerrado y roles de
bytes se pueden verificar. El JSON debe aportar un mapa de datos de origen
independiente; copiar al mapa un puntero extraído de la ROM no acredita ese
origen.

Una instrucción que atraviesa el intervalo se rechaza con su ancho completo,
incluidas ambas mitades de Thumb `BL`, pero solo en rutas que el escaneo de
punteros supuso. Un salto demostrado hacia esos bytes impide certificar el
mapa. Con evidencia insuficiente, la auditoría marca `unproved` y el Java
permanece igual. El filtro no traduce datos ni conecta el adaptador de copias.

`--closed-startup-crt-copy EVIDENCE_JSON` es una segunda opción
experimental para Node, con las mismas condiciones que el filtro anterior
y un solo intervalo de datos demostrado. Genera Java sin cartucho para una
familia cerrada de copias Thumb. A partir de 33 iteraciones verifica el
intervalo y el paso completos, en vez de emitir un caso por vuelta. El
límite de imagen de 4 KiB sigue vigente. Conserva los efectos
de la copia original y sustituye todos los sitios de lectura juntos. Si no
puede hacerlo, conserva el Java que habría generado sin la opción, incluso
cuando el filtro de datos ya había empezado a examinar candidatos.

El extractor separado `tools/elf32-arm-initialized-data.js` comprueba
secciones de datos inicializados de un ELF ARM acompañado por su huella
de confianza y compara sus bytes con la ROM final. No convierte un ELF
cualquiera en prueba de procedencia, no concede permiso de ejecución y aún
no está conectado a la CLI. Ninguna opción cambia el comportamiento de
Factory o implica soporte para una ROM comercial.

La variante `--closed-startup-crt-elf LINKED_ELF --trusted-elf-sha256 SHA256`
obtiene el intervalo del ELF en lugar de un JSON armado a mano. La huella
esperada debe venir de una fuente independiente y confiable. La CLI exige
una sola sección inicializada admitida y comprueba que tanto el origen de
los datos como el destino en RAM coincidan con lo que hace la copia. Un ELF
de identidad incorrecta o con un destino distinto conserva la salida original.

La huella identifica el ELF; no acredita que toda la ROM se produjo en la
misma compilación. La ROM se analiza por separado. Los bytes de la sección
reclamada se comparan con la ROM y el grafo de arranque debe probarse de nuevo.
Esta opción no habilita el traductor a partir de una ROM arbitraria ni cambia
el comportamiento de Factory.

### POSTFLG: lectura por byte sin BIOS físico

`node tools/tests/detached-postflg-differential.js /ruta/mgba_libretro.so`
compara el arranque sin BIOS físico y seis escrituras `STRB` a POSTFLG
en ARM y Thumb. La matriz también ejecuta la misma prueba sin depender
de mGBA, con la expectativa fija del arranque sin BIOS.
Java sin cartucho arranca en el juego con POSTFLG en `1`; las escrituras
del invitado no cambian ese byte, como en el modo sin BIOS de mGBA.
Los estados de guardado anteriores no restauran un valor visible erróneo
en ese byte. La prueba no acredita lecturas de mayor anchura, ejecución
dentro de un BIOS físico ni HALTCNT en la dirección adyacente.

### Límites de rechazo de escrituras BIOS y CRT a IWRAM protegida

Estos casos se prueban con el cartucho retirado al ejecutar Java. «Protegida»
significa aquí que el runtime tiene un puente CRT virtual instalado; no
equivale a un rango fijo de BIOS ni a error de escritura del hardware.

| Ruta | Verificado por el arnés | No cubierto por esa prueba |
| --- | --- | --- |
| BIOS dinámica de recursos: BitUnPack, LZ77, RLE, Huffman y Delta | Rechazo previo ante colisión con bytes o relleno que efectivamente se escribirían; resultado permitido no cambia. | Semántica y cronología BIOS completa; escrituras a IO no tratadas como IWRAM. |
| BitUnPack dinámico, entrada y salida en el mismo banco WRAM canónico | Los bytes de entrada leen las palabras completas de salida ya producidas; la última palabra parcial no se escribe. El arnés ARM/Thumb recorre dos reubicaciones y verifica que una anchura inválida tras releer la salida deja memoria y registros intactos. | El solapamiento en VRAM no usa este modelo; la comprobación nativa usa mGBA HLE, no BIOS física. |
| BIOS estática de recursos | LZ77/RLE/Diff16 en el escritor común, BitUnPack parcial y FastFill en sus rutas separadas. | No implica admisión estática de todos los argumentos o recursos. |
| CpuSet/CpuFastSet dinámicos, BgAffineSet y ObjAffineSet | Destino físico, cruces de espejo y orden de solapamientos legales; los huecos entre coeficientes dispersos no bloquean. | CpuSet/CpuFastSet comprueban fuentes WRAM físicamente disjuntas y lineales antes de escribir. Quedan fuentes ROM, espejos con wrap, excepciones de fuente con solapamiento y los otros servicios; no se convierten en transacciones. |
| CRT estático de datos y relleno | La fila materializada valida toda la salida antes del pase a cero o de cualquier relleno; admite puentes adyacentes. | Ruta parcial que sustituye marcas de código; no verifica IRQ ni DMA. |

La fila parcial del catálogo llama a `clearTypedCrtCode` como parte de la
sustitución de procedencia; no es equivalente a la fila de datos completa.
La instalación tipada de bancos ejecutables que viene de CpuSet/CpuFastSet se
prueba por separado: rechaza el tramo completo antes de alterar sus marcas
o literales, incluso si en el área protegida no hay un literal físico.
La prueba JVM usa ARM y Thumb, dirección canónica y espejo, y compara
las marcas y bytes antes/después del rechazo. La rama IRQ de arranque legado por DMA3 también comprueba su tramo antes de
publicar bytes o marcas; no se revierten las escrituras anteriores de MMIO o
de la tabla de callbacks. La prueba no abarca otras rutas IRQ/DMA.

## Datos inicializados por GNU CRT

Reconocer la rutina del enlazador permite acotar qué región va de ROM a RAM,
pero no basta para reconstruir su contenido. La ruta nueva reconoce una
fila `.data` enteramente a cero, hasta 4096 bytes, en el arranque GNU
devkitARM con publicación de heap y constructores. Emite una constante,
conserva el bucle de escritura y comprueba en vivo sus límites, origen,
destino y llamada. No habilita las filas con datos mixtos ni las de código
instalado. El oráculo compara dos disposiciones, palabras vecinas y un
control con un byte no cero en la misma familia.

El [diagnóstico de Pong](java/tests/PONG-DETACHED-FRONTIER.md) sigue
separado de esta prueba positiva. Identificar una región en ese juego
no hace que su contenido mixto pase a tener un dueño demostrado.

Para distinguir este fallo de una lectura de cartucho sin clasificar, el
informe incluye las claves Thumb que realmente emitieron la lectura del
bucle. `classify-detached-stop.js` exige una coincidencia única de clave y
dirección dentro de una fila totalmente sin representar. Una fila parcial
o un informe que no corresponde al mismo arranque no da esa prueba.

### CpuSet de 16 bits e instalación de código

El arranque con puntero Thumb etiquetado y llamada a la envoltura SWI 0x0B
admite copia de medias palabras además de palabras. El tamaño se obtiene con
la unidad real de transferencia, se mantiene la coincidencia exacta de
LR, origen, destino y control, y no se admite relleno ni espejos. Se conservan
la alineación a cuatro bytes y la validación de código, literales y entradas
para ambas anchuras. Para la ruta nueva de 16 bits, el límite conservador de
IWRAM excluye los últimos 512 bytes donde el BIOS puede usar su pila; no se
cambia el límite previo de 32 bits. El recibo de 16 bits exige las pilas
iniciales de sistema y supervisor en vivo; si se reubican, no usa esta
ruta de instalación.

`tools/tests/detached-copied-arm-two-piece.js` ejercita cuatro arranques
fríos en IWRAM/EWRAM, copias de 32 bits y de 16 bits (incluida una de 31
medias palabras) y comprueba los vecinos intactos. Las copias truncadas,
fuera de límites, con relleno u otros bits no admitidos se rechazan; una
anchura distinta con el mismo tamaño tampoco satisface el recibo. Se compara
contra stock mGBA opcionalmente y el Java se ejecuta tras borrar el cartucho. Se observa además el resultado de R3
del SWI de 16 bits en el punto de retorno, según el BIOS de stock mGBA.
