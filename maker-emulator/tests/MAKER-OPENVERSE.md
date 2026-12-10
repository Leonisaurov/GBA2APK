# Proveedores de portadas y fotos temáticas del Maker

El registro `CoverProvider` contiene los identificadores, rótulos y el mensaje de
consentimiento de cada proveedor. La galería no dispara consultas en conjunto:
se consulta únicamente el proveedor que el usuario elige y confirma. Conserva
por separado título/motivo, edición, estado y miniaturas de cada consulta durante
la personalización. `CoverComparison` limita cada fuente a seis miniaturas.

* **Libretro:** índice público de GBA, cotejo de título/edición en el dispositivo,
  caché privada y solicitudes exactas de imágenes del catálogo. Sigue tratándose
  de arte de sus titulares, no material con licencia libre verificada.
* **Wikimedia Commons:** título explícitamente confirmado, política existente de
  licencia CC0/CC BY verificada por archivo y atribución.
* **Openverse:** [API de búsqueda documentada](https://api.openverse.org/v1/)
  para motivos que escribe el usuario; **no** una fuente de portadas oficiales.
  La integración admite solo fotos que la API identifica como CC0 1.0 de
  [WordPress Photo Directory](https://wordpress.org/photos/guidelines/), cuya
  política exige CC0. El autor, la página y el JPEG HTTPS deben concordar;
  no se utiliza el proxy de miniaturas de Openverse ni hosts arbitrarios.
  Conservar autor, fuente, licencia e indicación de adaptación como ícono.
  Rechaza otras colecciones, redirecciones, respuestas maduras y metadatos
  insuficientes. Search: una solicitud JSON, 256 KiB y ocho filas; la galería
  consume hasta seis miniaturas, JPEG de hasta 4 MiB que se normaliza a PNG
  de 192 px. En HTTP 429 se detiene la tanda; no hay reintento automático.
  [Términos de Openverse](https://docs.openverse.org/terms_of_service).

Ejemplo verificado: `green gemstone` devuelve
[la fotografía de Manjil Aryal](https://wordpress.org/photos/photo/1146a1b0c8/),
usable como alternativa temática para un ícono, no como portada de Pokémon.
El arnés valida sus campos observados y los aislamientos entre fuentes. No hay
fotografías de terceros ni ROM en esta integración.
