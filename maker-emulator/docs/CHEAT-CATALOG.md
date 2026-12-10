# Trucos sugeridos e importación local
- **Pokémon Emerald (edición inglesa, BPEE revisión 0):** dos entradas CodeBreaker seleccionadas y traducidas de [Libretro Database](https://github.com/libretro/libretro-database/blob/master/cht/Nintendo%20-%20Game%20Boy%20Advance/Pokemon%20-%20Emerald%20Version%20%28USA%2C%20Europe%29%20%28Code%20Breaker%29.cht#L11), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Solo se admiten las entradas acotadas a RAM del catálogo, no los códigos maestros ni las escrituras de cartucho. Las dos entradas adaptadas conservan CC BY-SA 4.0.
- **Pokémon Edición Esmeralda (BPES, España, revisión 0):** identificado por la huella publicada en [Game Boy Hardware Database](https://gbhwdb.gekkio.fi/cartridges/AGB-BPES-0/fexcollects-1.html). Los códigos ingleses no se presentan como compatibles. [GameHacking.org](https://gamehacking.org/game/5623) registra CRC32 8C4D3108 para la edición española, pero la fuente exacta no concede permiso claro para incorporar su lista y publica códigos maestros no admisibles por el motor. El menú ofrece abrir la ficha y la importación local si el usuario tiene una lista compatible.
- **Cualquier juego:** importa un archivo RetroArch `.cht` con descripciones y códigos. El explorador de Android no necesita acceso general a tus archivos. Elige el formato exacto y verifica la región/revisión; el archivo no acredita su origen. Los valores `enable=true` se ignoran. Seleccionar una entrada solo la guarda apagada tras validarla con el motor. No hay descarga automática, telemetría, subida de ROM ni consultas por nombre o huella.
- Una obra derivada o parcheada no recibe recomendaciones solo por conservar la cabecera: la coincidencia local también exige tamaño, revisión y la huella SHA-256 pública exacta. La huella de cada ROM instalada nunca sale de la aplicación.

Pruebas: `CheatCatalogTest.java` ejercita coincidencias y rechazos, lectura acotada y formatos; `check-direct-cheats.sh` usa un cartucho sintético para comprobar que el motor carga en apagado, valida el rango y no cambia RAM hasta activar.

## Buscar por juego y ampliar el índice

El buscador funciona sin Internet y acepta título, código de cuatro caracteres,
idioma o región, con o sin acentos. Identifica la edición instalada de manera
local. Los enlaces de [GameHacking.org](https://gamehacking.org/system/gba)
abren la página original solo al pulsarlos; no llevan una ROM, huella ni
parámetros con datos de la app. Las fichas externas no son un catálogo
incorporado: que tengan códigos no garantiza que el motor los acepte. No hay
una API oficial de Nintendo integrada.

Para contribuir otra edición al índice incorporado, registra título y alias,
código, revisión, tamaño, huella pública comprobable y fuente en
`CheatIndex.EDITIONS`, separando cada región. Para probar una lista propia sin
recompilar, importa un archivo UTF-8 `.tsv` desde Trucos:

- Primera línea exacta: `GBA2APK-CHEATS-1`.
- Cada fila tiene ocho columnas separadas por tabuladores:
  código GBA, revisión decimal, tamaño en bytes, SHA-256 en minúsculas,
  formato (0 CodeBreaker, 1 GameShark, 2 GameShark raw, 3 Action Replay,
  4 Action Replay raw, 5 VBA), nombre, instrucciones separadas por `|`
  y una nota de procedencia/licencia en texto plano. Las líneas con `#`
  se ignoran.
- Elige solo fichas cuya edición, tamaño y SHA-256 coincidan. Una ficha
  local no garantiza que el código haga lo que promete: el motor verifica
  su rango al guardar. No se admite activar durante la importación.
- No incluyas ni distribuyas ROMs: la huella pública identifica la edición,
  y no se transmite al consultar el índice.

Al abrir las sugerencias o un archivo, filtra por nombre o formato y marca
las entradas que quieras guardar. Al cambiar el filtro, la selección permanece.
«Guardar apagados» verifica cada código e informa de duplicados, entradas
incompatibles y falta de espacio. No reemplaza grupos existentes ni activa
trucos al importar.

## Añadir objetos a la bolsa (experimental)

Con Emerald inglés BPEE revisión 0 con huella exacta, **Trucos → Añadir a la bolsa ·
experimental** permite elegir un Caramelo Raro, Poción, Superpoción, Hiperpoción,
Poción Máxima, Restaurar Todo, Antídoto, Cura Total, Revivir o Revivir Máximo.
Sus IDs y el bolsillo de objetos se verificaron contra
[las constantes](https://github.com/pret/pokeemerald/blob/master/include/constants/items.h)
y [la tabla de objetos](https://github.com/pret/pokeemerald/blob/master/src/data/items.h)
de pret/pokeemerald. No hay Pokémon seleccionables ni soporte de bolsa BPES
en esta versión; la identidad comercial BPES no basta para acreditar su
callback de campo y todos los controles de estado a la hora de escribir.
No es un código maestro, no parchea la ROM y no escribe el archivo de guardado.
Antes de probar, exporta una copia de tu partida. La opción solo se ejecuta
en una ciudad/ruta al aire libre con Link y trucos desactivados. No es una
opción para Esmeralda BPES o variantes que mantengan el código pero cambien bytes.

La ruta nativa vuelve a verificar edición exacta (SHA-1 de cartucho, cabecera
y tamaño), escena, tres punteros de bloques con la misma reubicación, bolsillo
y clave; verifica todas las filas antes de sumar uno a una pila con espacio o
crear una entrada vacía. Si la bolsa no coincide, no escribe nada. La ruta no
implementa elección de especie: el código de encuentros depende de qué
estructura usa cada edición y los ganchos/parches del cartucho no están admitidos.

Referencias de estructura: [símbolos BPEE](https://github.com/pret/pokeemerald/tree/symbols),
[guardado reubicado](https://github.com/pret/pokeemerald/blob/master/src/load_save.c),
[bolsa/clave](https://github.com/pret/pokeemerald/blob/master/src/item.c),
[ID de los objetos](https://github.com/pret/pokeemerald/blob/master/include/constants/items.h),
[campos de RAM](https://github.com/pret/pokeemerald/blob/master/include/global.h),
[escena](https://github.com/pret/pokeemerald/blob/master/include/main.h) y
[grupos del mapa](https://github.com/pret/pokeemerald/blob/master/data/maps/map_groups.json).
La prueba nativa de escritorio usa tres bolsas sintéticas con reubicación y claves
distintas y compara toda la memoria. No prueba juego completo ni Android físico.

## Fichas regionales y colecciones mGBA

- La edición francesa BPEF (rev. 0) y la japonesa BPEJ (rev. 0) se comparan
  localmente con los volcados de referencia documentados:
  [BPEF, GBHWDB](https://gbhwdb.gekkio.fi/cartridges/AGB-BPEF-0/3615retro-1.html)
  y [BPEJ, GBHWDB](https://gbhwdb.gekkio.fi/cartridges/AGB-BPEJ-0/fexcollects-1.html)
  (metadata CC BY-SA 4.0). Sus fichas de [Francia](https://gamehacking.org/game/5647)
  y [Japón](https://gamehacking.org/game/5611) se abren solo a petición.
- Las fichas de [Alemania](https://gamehacking.org/game/5646) e
  [Italia](https://gamehacking.org/game/5657) son enlaces orientativos, no
  verificaciones de ROM: los registros de placa consultados no publican su
  SHA-256. No heredan códigos BPEE ni se atribuyen compatibilidad automática.
- «Importar de RetroArch o mGBA» lee las colecciones de texto oficiales de
  [mGBA](https://github.com/mgba-emu/mgba/blob/master/src/core/cheats.c)
  organizadas en grupos `# nombre`. Si el archivo no declara el formato
  de un grupo, aplica el que seleccionaste. Las directivas conocidas de
  GameShark/Action Replay fijan el formato de ese grupo. No admite activar,
  instalar un maestro ni saltar el filtro de RAM al importar. Las directivas
  no reconocidas no producen grupos importables.

## Catálogo en línea de GBA2APK

En el APK del juego, **Trucos → Buscar trucos en línea → Consultar** descarga
`maker-emulator/catalog/cheats-v1.tsv` de la rama principal pública de GBA2APK
(GitHub Raw por HTTPS), solo con confirmación. No se envía el título, la ROM,
su código ni su huella, ni se descarga nada al abrir el juego. GitHub sí recibe
los datos habituales de conexión. No se usan redirecciones, catálogos de terceros
ni una supuesta API universal. La aplicación coteja código, revisión, tamaño y
SHA-256 localmente. Seleccionar y guardar un truco lo deja apagado y sujeto
a la misma validación de mGBA que un truco local.

El formato es `GBA2APK-CHEATS-1`. Las entradas pueden ampliarse por PR sin
cambiar el APK. Incluye por fila la edición/revisión exacta, la fuente y licencia.
Antes de aceptar entradas se debe verificar el código y su efecto (incluidas
escrituras vecinas), revisar si se autoriza la redistribución y conservar la
atribución. No publiquen ROMs ni códigos que requieran parches o maestros
rechazados por el motor. Si se cambia el formato, se publica otra ruta
versionada; no se reemplaza este esquema en caliente.

La revisión inicial trae las dos sugerencias ya revisadas, para **BPEE rev. 0**
inglés (Libretro Database, CC BY-SA 4.0, selección y nombres adaptados). No
descarga importaciones privadas ni extrapola trucos a BPES u otras ediciones.
Si no hay coincidencias o no hay red, la importación local sigue disponible.

### Búsqueda general en Libretro

**Trucos → Buscar trucos en Libretro** usa la revisión fijada de
[Libretro Database](https://github.com/libretro/libretro-database/tree/493bd57d76085920649f3e2e07fb14c766fc638b)
(datos agregados CC BY-SA 4.0; cada colección conserva su procedencia). El
APK descarga el DAT público No-Intro y coteja en el dispositivo SHA-1,
CRC32, tamaño y código. El hash sobre todos los bytes identifica también la
revisión exacta. No envía la ROM, sus huellas ni su código. En el segundo
paso sí se solicita a GitHub por HTTPS el archivo .cht con el nombre público
de la edición exacta; por eso la app lo explica y pide confirmación.
La búsqueda no descarga ni aplica nada al arrancar ni acepta redirecciones.

Sólo se ofrecen archivos CodeBreaker que etiqueten el mismo nombre completo
de No-Intro, incluidos región y revisión. No se adivinan sufijos de región,
no se sustituye una demo por la versión comercial y no se mezcla una edición
parcheada ni Esmeralda BPES con Emerald BPEE. A este pin la comparación de
nombres da 167 archivos coincidentes de 516 .cht de GBA; es cobertura
potencial de formato/identidad, no 167 juegos certificados. El código de
búsqueda no enumera juegos concretos. Otros formatos/regiones pueden seguir
sin ficha descargable; la importación manual permanece.

Primero se revisan los grupos sintácticos y luego mGBA los valida en modo
preview sin instalar ni activar nada. Los códigos admitidos siguen siendo
aportaciones externas: que el motor los acepte no demuestra su efecto real.
La selección sólo se guarda apagada; las ranuras y trucos previos no cambian.
El menú dejó de ofrecer el editor artesanal de objetos ni las sugerencias
fijas por juego como flujo normal.
