# Catálogos de Maker

Maker integra fuentes mediante adaptadores incluidos en la APK. El catálogo remoto aporta datos, no código ejecutable de Android. No se cargan plugins descargables, bibliotecas nativas ni scripts de terceros.

## Contrato de cada fuente

- Identificador estable, nombre visible, finalidad (portada del editor, imagen temática reutilizable, códigos), estado, política de red y origen de los resultados.
- Consulta explícita: presentar qué servicio se abrirá, qué se envía y en qué momento. La ROM, su ruta, guardados y huellas se quedan en el dispositivo. Un nombre canónico público puede formar parte de la solicitud.
- Protocolo acotado con HTTPS, destinos y formatos específicos; rechazar redirecciones no admitidas, catálogos truncados, rutas engañosas y respuestas excesivas. Ninguna clave privada se distribuye en la APK.
- Resultados conservados por fuente y edición. Una búsqueda vacía o un fallo no borra el resultado de otra fuente. Un diseño original, la imagen local y la importación local no requieren internet.
- Para imágenes, conservar referencia, autor, licencia cuando aplique y adaptación. Una portada de un editor o una referencia externa no se presenta como arte libre. Una foto temática no se presenta como portada oficial.
- Para códigos, conservar la procedencia y la edición exacta. La fuente no activa nada directamente. El flujo valida el formato con el motor, permite elegir y guarda apagado. No sustituir regiones, revisiones, demos, ROMs modificadas ni formatos binarios por aproximación. El selector mantiene filas por fuente y edición; una actualización nunca cambia la fuente de una fila elegida. No deduplicar implementaciones distintas por el nombre del efecto. Al guardar, eliminar solo copias de igual formato y secuencia de instrucciones, conservando el primer resultado seleccionado (o el que ya estaba guardado).

## Alta de otra fuente

1. Comprueba documentación, autenticación, condiciones y un resultado real. No convertir un enlace de referencia o una web sin API en una descarga anunciada.
2. Define qué parte del proveedor se puede usar con fidelidad y los estados que se mostrarán: sin coincidencias, formato no admitido, servicio no disponible, se requiere configuración.
3. Añade un adaptador y sus pruebas: un título no usado al implementar, regiones distintas, respuesta corrupta, límites y errores, sin activar ni borrar contenido. En un proveedor de trucos verifica también que el preview no modifica memoria ni grupos guardados.
4. Valida el empaquetado antes de publicar con el flujo de CI. Una descarga correcta no es evidencia de compatibilidad en juego ni de una prueba completa en Android.

Link es un subsistema independiente. Sus pruebas de transporte no habilitan fuentes ni trucos durante una sesión y tampoco se consideran prueba de intercambio hasta que el arnés observe los dos extremos.
