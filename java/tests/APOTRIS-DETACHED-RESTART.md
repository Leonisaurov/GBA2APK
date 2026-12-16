# Fresh Apotris v4.2.0 cold-build and restart check

Supply the exact `Apotris.gba` member of the [author's GBA release ZIP](https://apotrisstorage.blob.core.windows.net/binaries/Apotris-v4.2.0GBA.zip),
listed on the [official Apotris downloads page](https://akouzoukos.com/apotris/downloads),
and a local stock mGBA libretro build from 26b7884bc25a5933960f3cdcd98bac1ae14d42e2:

```sh
bash java/check-apotris-detached-restart.sh /path/to/Apotris.gba /path/to/mgba_libretro.so
```

The launcher uses a fresh empty-profile, typed CRT/IRQ build and an audit.
It removes the compilation copy of the ROM and passes only compiled classes
and an empty cartridge file to both new JVMs. The original file is read
separately by the stock reference. No checkpoint, seed override or running
APK is involved. All intermediate outputs are deleted on exit.

The replay checks Game Over, Done, Play Again, READY, cleared board, zero
score and a new piece. On both backends, adding Left moves that piece by
exactly eight pixels and the displacement persists after release. The
matched path without Left does not move the piece that way. Two game-over
landmark frames match in RGB5 at the compared phases; other crops and
movement are judged by the existing replay verifier. No global timing,
palette, whole-game, Android or release claim is made.

This exact build used a budget of 24,000. A separate build at 12,000 with the
same options refused a direct Thumb initializer target before frame 1;
the larger budget reached it. This is an acceptance witness at the given
budget, not a fix to worklist scheduling or proof that all static routes
are resolved.

### Guardado de batería y arranque en frío

`bash java/check-apotris-detached-restart.sh --battery ROM MGBA_LIBRETRO.so`
usa dos partidas con las mismas entradas hasta Game Over. Una confirma y la
otra no. Sus guardados de batería de 64 KiB deben ser distintos, y dos JVM
nuevas sin cartucho deben poder leer y volver a guardar cada uno sin cambiar
un byte. mGBA acepta ambos guardados y llega a la misma pantalla de opciones
de Marathon. Se compara el encabezado, no el fondo animado. No se compara
el valor mostrado en la tabla de récords ni se usan estados instantáneos.
El lanzador elimina todos los archivos de prueba al terminar.

### Menú de estadísticas: límite conocido

Con `--stats-frontier`, el lanzador comprueba otra ruta con un arranque
nuevo: menú principal → **Stats**. El mGBA de referencia muestra esa
pantalla. Java sin ROM aún se detiene después del cuadro 265, al leer una
entrada de la tabla virtual del constructor de la vista. La validación
del objeto, su borrado y sus subobjetos permite traducir la llamada
anterior al método que reemplaza la escena, sin sustituir el constructor.
La llamada virtual posterior que construye la vista sigue sin traducir.
Pasar este diagnóstico **no** equivale a abrir Stats; si desaparece el
error, hay que comprobar la pantalla en Java.
El detector no incluye bytes del cartucho ni cambia la traducción.
