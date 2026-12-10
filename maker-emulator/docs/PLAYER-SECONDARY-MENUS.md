# Menús secundarios del Player: auditoría y adopción

No se cambia el lienzo, el tamaño del juego, las teclas, los guardados ni los
trucos. El menú raíz ya tiene su cuadrícula compacta. El nuevo contenedor
`CompactPlayerDialog` es para menús secundarios; ahora lo usan Partidas, Sonido, Mandos, Controles táctiles y las ranuras.

| Pantalla | Hallazgo en la implementación actual | Cambio recomendado |
| --- | --- | --- |
| Partidas | Seis acciones en la lista genérica; el archivo del cartucho parece equivalente a un estado. Durante Link, la lista deja pulsar opciones que después rechaza. | Mostrar primero el guardado rápido y las ranuras. Separar «Guardado del cartucho (.sav)» con una línea que explique qué exporta. Si Link bloquea acciones, deshabilitarlas y explicar por qué; conservar las comprobaciones del motor. |
| Ranuras | Fila de 76 dp, botón de 62 dp; miniatura solo cuando existe. El identificador y fecha quedan desplazados entre filas ocupadas/vacías. | Usar la vista desplazable con un lugar consistente para miniatura o estado y dos columnas únicamente donde quepan. Conservar la confirmación de sobrescritura, el distintivo de estado ocupado sin imagen y la carga deshabilitada para una ranura vacía. |
| Sonido | Abrir una lista para una sola opción oculta el estado actual. No hay control de volumen individual en esta pantalla. | Etiquetar la acción «Audio: activado/silenciado» o usar un interruptor; no prometer un volumen independiente si no está implementado. |
| Mandos y accesorios | La misma lista mezcla mandos con dispositivos que quizá no estén presentes. «Controles táctiles» vuelve a abrir otra lista de plataforma. | Poner primero controles táctiles y mando externo. Separar accesorios y mostrar «no compatible» en vez de encadenar una acción sin resultado; consultar capacidades existentes. No cambiar el editor sobre el lienzo. |

El contenedor toma el área útil de la ventana y sus insets, mantiene objetivos
de toque de al menos 48 dp y usa un cuerpo desplazable acotado. Cuando una
ventana es demasiado baja para una cabecera fija, la cabecera también se
desplaza. `slotColumns()` es una recomendación para el dueño del selector, no
una modificación de las partidas. El texto ampliado usa una sola columna.

Adopción pequeña: sustituir el helper de menús secundarios, no los callbacks
del motor. Para contenido personalizado, construir una sola columna de
contenido sin otro ScrollView y pasarla a `show(View)`; el Dialog devuelto
permite cerrar al ejecutar la acción. Mantener las confirmaciones explícitas.
Comprobar Android horizontal por debajo de 200 dp de alto, fuente 1.5–2×,
foco con mando, volver desde diálogo secundario, y cargar/guardar durante Link.
Las pruebas del modelo no sustituyen la comprobación visual de Android.
