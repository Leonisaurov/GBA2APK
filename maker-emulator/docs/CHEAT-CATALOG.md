# Trucos de catálogos externos

**Trucos → Buscar trucos por proveedor → Libretro** consulta el estado actual de [Libretro Database](https://github.com/libretro/libretro-database). Maker usa la misma revisión del proveedor para leer el índice No-Intro y descargar la colección. No incluye una lista de códigos mantenida a mano.

El índice se descarga entero y la comparación por SHA-1, CRC32, tamaño y código de cartucho se hace en el dispositivo. La app no envía esos datos ni tu ROM. Si encuentra coincidencia, GitHub recibe el nombre público de la edición en la ruta del archivo solicitado y los datos habituales de conexión; la interfaz pide confirmación antes de consultar.

Los archivos etiquetados CodeBreaker deben coincidir con el nombre completo, región y revisión. No se sustituyen ediciones, demos ni ROMs parcheadas. Libretro puede no tener archivo compatible para un juego o región. Las filas se revisan sin activarlas y sólo se guardan apagadas; que el motor reconozca un código no garantiza su efecto en una partida real.

Sigue disponible la importación de colecciones RetroArch (.cht), exportaciones mGBA y catálogos locales UTF-8:

- Primera línea de un catálogo local: `GBA2APK-CHEATS-1`.
- Cada fila tiene ocho columnas separadas por tabuladores: código GBA, revisión decimal, tamaño en bytes, SHA-256 en minúsculas, formato (0 CodeBreaker, 1 GameShark, 2 GameShark raw, 3 Action Replay, 4 Action Replay raw, 5 VBA), nombre, instrucciones separadas por `|` y nota de procedencia/licencia.
- En un catálogo local solo aparecen entradas de la edición exacta. La procedencia declarada en el archivo y la edición cotejada se muestran en cada fila. Las ofertas de dos fuentes se pueden elegir por separado aunque sus instrucciones sean iguales; la biblioteca guarda un solo código por formato e instrucciones. No se transmiten archivos ni se activan códigos al importar.

`catalog/cheats-v1.tsv` se conserva congelado por compatibilidad con Maker 0.1.11 y 0.1.12. Las versiones nuevas no lo consultan.

### Registro de proveedores y MiSTer

Cada proveedor define identificador, responsable, origen y consentimiento.
Cada búsqueda conserva proveedor, edición exacta, revisión de origen y
artefacto consultado. El núcleo del juego sigue rechazando códigos no
admitidos y el guardado nunca activa un truco. Libretro sigue activo.

MiSTer / GameHacking.org está registrado pero desactivado: falta aclarar
el permiso de reutilización del catálogo y validar más operaciones. El
modelo experimental **sin acceso a red ni al juego** comprueba sólo
escrituras incondicionales de 1, 2 o 4 bytes con máscara contigua y
dirección canónica EWRAM, según
[las instrucciones del núcleo GBA de MiSTer](https://github.com/MiSTer-devel/GBA_MiSTer/blob/93790a023395bbd90e5eaf4dfb2cb5910afd55f5/rtl/gba_cheats.vhd).
No admite instrucciones condicionales, máscaras disjuntas, IWRAM, ROM,
registros de hardware, direcciones espejo ni metadatos no reconocidos.
El arnés comprueba equivalencia byte a byte; esto **no** certifica que los
códigos sean seguros para una partida, ni permite descargarlos/activarlos.

### Caché local del catálogo

El almacenamiento del catálogo conserva bytes de la última respuesta válida
para la ROM exacta, por separado de los trucos guardados. Al abrir Libretro se muestra primero la copia guardada,
sin conexión ni confirmación. Solo se solicita permiso de conexión si no
hay copia o si pulsas **Actualizar**. Los resultados nuevos no sustituyen
una selección en curso hasta pulsar **Ver nuevos**. Los códigos se analizan otra vez y se someten al motor
actual: no persistimos el resultado de la validación ni su activación.
Tras consentimiento, una actualización consulta primero la referencia de
Libretro con `If-None-Match`; un `304` o la misma revisión evita volver
a descargar la colección y el índice. Un fallo de red o una respuesta
inválida no borra la copia anterior. La caché limita espacio por bytes y
su limpieza no modifica los trucos guardados ni las partidas.
