# Cooperativo por Wi-Fi con perfiles firmados

Maker no trae juegos, parches ni perfiles de títulos. En **ROM + parche**
puedes usar tu propia ROM y un BPS que incluya un perfil cooperativo
compatible. Si lo reconoce, el diálogo dice **Parche cooperativo compatible**.
Los BPS ordinarios y los UPS no ganan compatibilidad cooperativa por cambiar de
nombre; el aplicador actual admite BPS y UPS.

1. Cada jugador genera e instala su APK con la misma edición de ROM y el mismo
   parche compatible. No intercambien APK ya generadas: contienen su ROM.
2. En la misma red Wi-Fi, abran **Co-op** en el menú del reproductor. Una
   persona crea la invitación; la otra la pega. Acepten la conexión solicitada.
3. Ya en el mapa, abran **Start → Coop**. Un jugador solicita compartir el mapa
   y el otro acepta dentro del juego. Abrir Link por sí solo no comparte el
   nombre, el aspecto ni la posición. Se muestra el nombre solo junto al
   personaje remoto; cada jugador controla y guarda su partida por separado.

No se incluyen combates compartidos, Bluetooth ni USB para este cooperativo.
No se consumen estados rápidos, cambios de velocidad ni trucos durante la sesión.

## Separación de archivos

Maker valida la firma P-256 del perfil GCPR de los metadatos BPS, el contenido
del parche y las huellas de los archivos antes y después de aplicar el parche.
Solo el registro firmado y el juego del usuario pasan al APK local. No
se envía la ROM, el parche ni el perfil a un servidor. El Player vuelve a
verificar la firma y la ROM cargada y el núcleo comprueba su compatibilidad
antes de habilitar el buzón de co-op.

El Maker distribuido contiene únicamente código, la clave pública y una
plantilla sin ROM ni perfil. El laboratorio usa sus propias fuentes y
credenciales temporales. Ni el nombre de archivo ni una coincidencia de CRC
son autorización para habilitar el buzón.
