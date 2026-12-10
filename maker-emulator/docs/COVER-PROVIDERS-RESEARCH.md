# Tercera fuente de portadas: evaluación

Estado al 10 de diciembre de 2026: investigación; ningún servicio de abajo está integrado. Maker ya cuenta con Commons y Libretro. **Primera candidata: ScreenScraper**, si se obtiene una credencial del proyecto y se verifican las condiciones para servir las miniaturas elegidas. Distinguir la disponibilidad de una portada de cualquier licencia para adaptarla, guardarla en una APK o redistribuirla.

| Proveedor | Evidencia para Pokémon Esmeralda / GBA | API, acceso y límites | Decisión |
| --- | --- | --- | --- |
| ScreenScraper | [Ficha pública 84406, plataforma 12](https://www.screenscraper.fr/gameinfos.php?gameid=84406&plateforme=12) y [registro regional de ejemplo](https://www.screenscraper.fr/rominfos.php?romid=161333). | [API v2 oficial](https://www.screenscraper.fr/webapi2.php?alpha=0&numpage=0): búsqueda por título y sistema, detalle y tipos de medios; identificador y contraseña de desarrollador, nombre del software y credenciales de miembro cuando correspondan. Cuotas por miembro por minuto/día, límite de concurrencia según nivel; software obligado a respetarlos. App completamente gratuita/distribuida o autorización previa según condiciones. | Mejor ajuste retro y regional. Hacer el primer corte por título, no por huella. |
| IGDB | [Ficha pública 1517](https://www.igdb.com/games/pokemon-emerald-version/) con plataforma GBA y variantes de nombre. | [Documentación](https://api-docs.igdb.com/): POST a games/covers/game_localizations; app Twitch, client secret solo en servidor, Client-ID y bearer token; 4 solicitudes/s y 8 abiertas. Uso no comercial gratuito bajo acuerdo Twitch; colaboración y atribución según condiciones de uso. | Alternativa a ScreenScraper si se deploya un proxy, pero comprobar en API si sus localizaciones tienen portada española antes de prometerlo. |
| TheGamesDB | [Ficha pública 2365](https://thegamesdb.net/game.php?id=2365), no confundir con hacks ni con [el registro japonés](https://thegamesdb.net/game.php?id=104016). | [OpenAPI oficial](https://api.thegamesdb.net/) y [spec mantenida](https://github.com/TheGamesDB/TheGamesDBv2/blob/master/API/spec.yaml): ByGameName con clave API, filtro de plataforma y opción de boxart; hay endpoint de consulta de cuota. No asumir cuota fija sin una clave ni usar claves de otro cliente. La licencia del código del servidor no autoriza redistribuir portadas. | Alternativa si se obtiene clave y se verifica arte de frente de la región correcta con consulta real. |
| LaunchBox | [Entrada pública 2243, imágenes](https://gamesdb.launchbox-app.com/games/images/2243-pokmon-emerald-version) con portada frontal España, Europa, Japón, etc.; España está marcada 1474×1484. | [El administrador documentó](https://forums.launchbox-app.com/topic/30123-launchbox-games-db-external-scraper/) el ZIP diario de metadatos como vía para terceros en lugar de una API REST; la [guía actual](https://feedback.launchbox-app.com/en/help/articles/7997304-using-games-database-media-in-launchbox) separa el índice de las imágenes descargadas. No se encontró una API REST pública documentada para pedir la portada por título. | Útil como referencia o para comparar edición; el HTML y el CDN público no son un contrato de integración ni una licencia para incorporar imágenes en una APK. |

## Pruebas públicas reproducibles

Las fichas públicas de la tabla acreditan que el juego tiene registro, no una respuesta exitosa bajo una credencial de desarrollador. Estas consultas de título fijo no usaron una ROM, una cuenta, datos de usuario ni claves:

```sh
# HTTP 200 con texto «Erreur de login» en esta comprobación; no es éxito de API.
curl --max-time 10 -sS -w '\nHTTP %{http_code}\n' \
  'https://api.screenscraper.fr/api2/jeuRecherche.php?output=json&systemeid=12&recherche=Pokemon%20Emerald%20Version'
# HTTP 418 y JSON de error genérico en esta comprobación sin clave.
curl --max-time 10 -sS -w '\nHTTP %{http_code}\n' \
  'https://api.thegamesdb.net/v1/Games/ByGameName?name=Pokemon%20Emerald%20Version&filter%5Bplatform%5D=5&include=boxart'
```

No se probó una llamada autenticada. Las fichas se verificaron en el sitio público. La consulta anónima directa de IGDB y la consulta de cabeceras del ZIP de LaunchBox agotaron el tiempo en este entorno; ello no demuestra que los servicios estén caídos.

## Primer corte y privacidad

1. En Maker, mostrar a qué proveedor se enviará la consulta. Solo tras elección explícita, enviar **título canónico público** y plataforma `12` al adaptador de ScreenScraper. Resolver edición y región localmente y dar preferencia a una coincidencia frontal que declare la región, sin presentar un resultado de otro mercado como exacto. No traducir automáticamente un nombre de hack a su título base como si fueran la misma edición.
2. `jeuRecherche.php` admite título/sistema. `jeuInfos.php` también puede pedir información por ID conocido; la variante de identificación de ROM ofrece coincidencia por CRC, MD5 o SHA-1 y campos como nombre y tamaño en sus ejemplos. Eso puede identificar una copia y no lo necesita una portada. No implementar la identificación remota por huella: ningún hash, ROM, ruta ni guardado sale del dispositivo.
3. Usar credenciales otorgadas al proyecto y guardar los secretos solo en un backend aprobado, nunca en la APK, registros, historial ni URLs de imágenes entregadas al teléfono. Confirmar con la documentación de la credencial si admite servir imágenes/caché para ese flujo; si no, limitarse a una referencia o mantener deshabilitada la fuente.
4. Respetar cuotas por minuto/día y concurrencia, consumir la cuota que reporte el proveedor, deduplicar peticiones y distinguir credenciales (`403` o cuerpo de error), límite (`429`), cuota diaria (`430`) y ausencia (`404`). No reintentar en bucle ni usar credenciales ajenas. El fallo de un proveedor no borra imágenes encontradas en otras fuentes ni impide usar una imagen local.
5. Antes de habilitar, probar tres casos desde el adaptador autenticado: Esmeralda en dos regiones, un título GBA distinto y una consulta sin coincidencias; revisar procedencia/licencia por resultado. Una portada visible en la ficha pública no constituye permiso para integrarla por sí sola.
