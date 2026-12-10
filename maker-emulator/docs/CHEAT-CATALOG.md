# Trucos de catálogos externos

**Trucos → Buscar trucos en Libretro** consulta el estado actual de [Libretro Database](https://github.com/libretro/libretro-database). Maker usa la misma revisión del proveedor para leer el índice No-Intro y descargar la colección. No incluye una lista de códigos mantenida a mano.

El índice se descarga entero y la comparación por SHA-1, CRC32, tamaño y código de cartucho se hace en el dispositivo. La app no envía esos datos ni tu ROM. Si encuentra coincidencia, GitHub recibe el nombre público de la edición en la ruta del archivo solicitado y los datos habituales de conexión; la interfaz pide confirmación antes de consultar.

Los archivos etiquetados CodeBreaker deben coincidir con el nombre completo, región y revisión. No se sustituyen ediciones, demos ni ROMs parcheadas. Libretro puede no tener archivo compatible para un juego o región. Las filas se revisan sin activarlas y sólo se guardan apagadas; que el motor reconozca un código no garantiza su efecto en una partida real.

Sigue disponible la importación de colecciones RetroArch (.cht), exportaciones mGBA y catálogos locales UTF-8:

- Primera línea de un catálogo local: `GBA2APK-CHEATS-1`.
- Cada fila tiene ocho columnas separadas por tabuladores: código GBA, revisión decimal, tamaño en bytes, SHA-256 en minúsculas, formato (0 CodeBreaker, 1 GameShark, 2 GameShark raw, 3 Action Replay, 4 Action Replay raw, 5 VBA), nombre, instrucciones separadas por `|` y nota de procedencia/licencia.
- En un catálogo local solo aparecen entradas de la edición exacta. No se transmiten archivos ni se activan códigos al importar.

`catalog/cheats-v1.tsv` se conserva congelado por compatibilidad con Maker 0.1.11 y 0.1.12. Las versiones nuevas no lo consultan.
