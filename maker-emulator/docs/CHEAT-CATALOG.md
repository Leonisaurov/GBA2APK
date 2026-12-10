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
