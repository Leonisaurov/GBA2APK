# Android 35: conservar la fuente de un truco elegido

Este laboratorio usa la clase real `DirectActivity`, con el selector, el
adaptador visual, la adopción de resultados y la biblioteca de producción
sin modificaciones. Compila también el motor nativo fijado del Player.
La APK es desechable, tiene ID de paquete propio y no declara permiso de
Internet. No es un APK de Maker distribuible.

En el espacio privado de esa APK se instala un cartucho **sintético de
512 bytes**, generado a partir de ceros; no contiene datos comerciales ni
una partida. La prueba introduce resultados TSV locales en el punto de
entrega del catálogo. Las etiquetas representan dos fuentes ficticias, no
la disponibilidad de proveedores externos ni una consulta efectiva.
La comparación de edición utiliza la cabecera y el SHA-256 del cartucho
que abrió el Player. El laboratorio adelanta una actualización local
pendiente para poder probar el botón de adopción sin conectar a Libretro.

Comprueba sobre vistas reales, inyectando toques:

1. Dos ofertas con las mismas instrucciones aparecen por separado.
   Marcar B no marca A; una tercera fila de la revisión ajena no aparece.
2. El actualizador rechaza una entrega con otro objeto de cartucho. Al
   aceptar «Ver nuevos» con un catálogo local reordenado y un título nuevo,
   sigue elegida la fuente B del cartucho instalado, no la A.
3. «Seleccionar todos» marca las dos ofertas. «Guardar apagados» conserva
   un solo código, con la primera fuente elegida (B), el título actualizado
   y el estado «Apagado». También se comprueba la persistencia, la ausencia
   de códigos activos y que ni la edición ajena ni el cartucho se modifican.

Para compilar el arnés sin construir ni instalar APK:

```sh
ANDROID_SDK35_DIR=/ruta/sdk/platforms/android-35 \
ANDROID_SDK35_BUILD_TOOLS=/ruta/sdk/build-tools/35.0.0 \
bash build-sdk35.sh
```

La rama aislada `maker-cheat-provenance-exact-aosp` ejecuta
`ci-aosp.sh` sobre el padre exacto del candidato. Usa KVM solo si ya está
debidamente disponible; en otras máquinas se usa el modo TCG soportado por
el emulador. No cambia permisos, udev ni configuración de KVM del host.
El control final exige el marcador `MAKER_CHEAT_PROVENANCE_EXACT_AOSP_OK`
y un solo código de instrumentación `-1`. Un error antes de instalar no
equivale a una prueba Android. No se guarda ni publica la APK, la clave ni
el cartucho generado.
