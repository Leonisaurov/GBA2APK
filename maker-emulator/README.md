# GBA2APK Maker · beta 0.1

## Versiones y actualizaciones

Instala Maker desde los [Releases de GBA2APK](https://github.com/Leonisaurov/GBA2APK/releases).
Maker revisa si hay un release estable nuevo al abrirse. Si lo hay, ofrece
descargarlo y comprueba el SHA-256, la versión, el paquete y el certificado de
firma antes de abrir el instalador de Android. El instalador siempre solicita
confirmación. La descarga temporal no se añade a Descargas.

Maker es el empaquetador provisional con mGBA, separado del traductor nativo
del repositorio. El archivo de Maker no contiene ninguna ROM. Solo las APKs
que genera el usuario incluyen su ROM; no comparta una APK de juego si no
tiene derecho a distribuirla.

El Maker usa Internet para buscar actualizaciones al abrirse y, solo si se
elige «Buscar portada», para consultar un título confirmado en Wikimedia Commons.
La búsqueda no envía ROM, parche, ruta ni hash. Los íconos pixelados y las imágenes
que elige localmente el usuario funcionan sin Internet. Si no hay una coincidencia
con licencia compatible, puede usar cualquiera de esas opciones. Una portada
encontrada en línea se conserva localmente para reconstruir desde el historial sin red.

## En Android

1. Instala GBA2APK-Maker.apk (Android 8 o posterior; ARM64 o x86_64).
2. Elige tu archivo .gba, con opción de aplicar un parche BPS o UPS. Puedes
   instalar el juego desde Maker o guardar la APK firmada. Android pide permiso
   por origen cuando corresponde, y confirma la instalación por separado.
3. En **Controles**, elige tema, cruceta o joystick y modifica la posición.
   **Guardar** confirma la distribución; **Atrás** cancela los cambios.
4. El botón de avance rápido alterna entre 1× y la velocidad elegida. Mantén
   pulsado para guardar un valor entre 2× y 5×. El audio sigue activo y sube
   de tono al acelerar; alcanzar el multiplicador depende del dispositivo.
5. En **Partidas** están el guardado rápido, el autoguardado y cinco ranuras,
   el mapeo de mandos HID reconocidos por Android, los grupos locales de trucos
   y el sensor solar manual o la vibración opcional en juegos compatibles. Los trucos afectan solo RAM
   y no se reactivan al reabrir el juego.

El guardado de cartucho es independiente. El autoguardado toma un estado cada
30 segundos. Al abrir el juego se reanuda el último estado válido guardado
(autoguardado o guardado rápido); puedes desactivar esta opción en **Partidas**. No desinstales juegos con partidas
importantes: aún no se exportan guardados. La misma ROM puede generar el mismo
identificador, pero una APK firmada por otro Maker no puede actualizar la de
tu teléfono. No se probó un mando físico.

La edición pública sigue de un jugador: el menú de Link de Wi‑Fi está bajo una
guardia de compilación apagada. Si se activa para una candidata, cada juego
instalado pide «Activar para este juego» antes de ofrecerlo. Activar no conecta:
solo «Crear invitación» o «Unirme» abren una conexión en la misma subred
privada IPv4. Es experimental y requiere que los juegos entren a un modo de
cable compatible. No incluye descubrimiento, Bluetooth ni USB para Link.
El fork mGBA Wi-Fi Link 0.2.0 requiere dos ROMs idénticas y un frontend Netpacket.
Cable Club de FireRed sigue pendiente de prueba; Union Room es otro protocolo.
Mando Bluetooth no equivale a Link Bluetooth. USB-IP no es USB-C directo.

## Construcción

Linux, JDK 17 o 21, Python 3, platform SDK 35, Build Tools 35.0.0,
NDK 28.1.13356709 y CMake 3.22.1. Exporta ANDROID_SDK_ROOT y ejecuta
bash scripts/build-native.sh arm64-v8a. Usa estas variables para producción:

- MGBA_ANDROID_SRC: build/native/upstream (fuentes fijadas y parche aplicado).
- SDL2_SRC: build/native/SDL2-2.30.9.
- PLAYER_LIBRARIES: build/native/libs.
- MAKER_KEYSTORE: ruta privada a una clave propia; MAKER_KEY_PASS: contraseña
  de la clave en entorno, nunca en repositorio. El alias predeterminado es maker.

Ejecuta bash scripts/build-manual.sh para la ruta independiente de APKC,
luego bash scripts/check-host.sh y bash scripts/check-signed.sh.
Para APKC, usa el commit e7bfd01bdd76f829fe6a714dabb0749298efb629.
Configura ANDROID_HOME, JAVA_HOME y APKSIG_LIBRARY (con el JAR filtrado de
build/manual/apksig.jar), y corre bash scripts/build-apkc.sh. El Maker firma
cada juego en AndroidKeyStore, no ejecutando APKC en el teléfono.

La salida de esta beta fue construida con APKC. Las verificaciones de escritorio
cubrieron la firma, identidad y empaquetado de tres juegos sintéticos; dos de
la misma ROM y uno distinto, más controles de formato, tamaño y almacenamiento.
Figura también un workflow no ejecutado aquí que instala Maker y un Player
sintético y espera un cuadro presentado por el núcleo, no sólo la pantalla
de inicio. No prueba el selector del Maker, persistencia real en Android,
FireRed completo ni Link. Los prototipos JVM de reasignación y archivos de
estado son independientes de las interfaces nativas.

NOTICE.txt y licenses/ contienen las revisiones exactas y las licencias.

Aparte del empaquetado, `tests/runtime/check-sram-frame.sh` verifica cuadros y SRAM
en el núcleo mGBA de escritorio. `experiments/link-netpacket/` contiene una prueba
local de dos procesos contra la variante experimental y no integra Link al Player.
