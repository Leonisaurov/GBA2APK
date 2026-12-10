# Pendientes de las apps generadas

**Criterio: de lo particular a lo general.** Un fallo en un juego revela algo
que falta en el traductor, no una razón para programar una excepción por título.
Identificar qué instrucción, estructura o comportamiento se comparte; probarlo
con ejemplos independientes y casos parecidos que deban rechazarse. Después,
volver al juego que reveló el fallo para comprobar que el cambio resuelve el
problema original.

La prioridad de esta etapa es la traducción general y su verificación con
programas y juegos independientes. Los recorridos de juego son regresiones
cortas; los estados raros se fuerzan y se comparan de forma reproducible.
La [auditoría de arquitectura](ARCHITECTURE.md) fija el trabajo por clases de
comportamiento. El [inventario de brechas](COVERAGE.md) distingue cobertura, límites y
pruebas de aceptación por familia. Las funciones de esta página se retoman
cuando esa etapa deje margen; ninguna se da por entregada por existir en un
prototipo anterior.

## Validación principal sin teléfonos

Las regresiones deben poder ejecutarse sin Androids físicos. El [registro de
evidencia Android](java/ANDROID-VALIDATION.md) enlaza el contrato oficial, las
pruebas y las brechas por función. Separar tres
tipos de evidencia:

1. **Comportamiento:** instrucciones y estado GBA comparados con oráculos,
   reinicio y replay reproducibles, fallos inducidos y condiciones límite.
2. **Integración simulada:** rutas y ciclos de vida controlados, dos juegos
   autónomos intercambiando datos, fragmentación, permisos denegados, pérdida
   de conexión y reconexión. Distinguir TCP real en host de adaptadores
   virtuales Bluetooth y USB.
3. **Artefacto Android:** compilar, firmar e inspeccionar los APK sintéticos
   con el SDK. La presencia de un permiso, una Activity o DEX válido no
   equivale a ejecutar la app en ART. Si hay un entorno Android virtual
   reproducible, registrar esa evidencia por separado.

La ausencia de teléfonos no detiene el desarrollo ni convierte el arnés en
prueba de hardware. Compatibilidad con radios, cables y variantes de sistema
queda como incertidumbre explícita, no como tarea obligatoria del usuario.

## Controles, estados y trucos

- [x] Pausar y reanudar desde el juego en Android. Conserva el guardado
  ordinario y no pausa unilateralmente una sesión de enlace.
- [ ] Guardar y cargar estados instantáneos en tres slots independientes.
  Validar versión, identidad del juego, integridad y recuperación después de
  cerrar la app. No sustituir ni sobrescribir el guardado normal del juego.
- [ ] Retroceder con un historial acotado y añadir avance rápido sin que el
  guardado ordinario ni el audio queden en un estado incoherente.
- [ ] Admitir códigos de trucos locales en formatos verificados. Mantenerlos
  desactivados por defecto; no ejecutar códigos no reconocidos.

Este árbol cuenta con puntos de control en el arnés JVM y un almacén
aislado de tres slots con integridad y recuperación. No está conectado
al estado de `Game` ni a la app publicada y no sustituye la partida normal.

## Enlace local entre dos juegos

Consulta la [matriz de validación Android](java/LINK-PLATFORM-VALIDATION.md)
para separar las pruebas automatizadas del juego, las decisiones de permisos
y los requisitos del cable. El [protocolo de contraste físico](java/LINK-ACCEPTANCE.md)
queda como referencia opcional, no como bloqueo para la validación principal.

- [x] Probar por separado el estado de registros del modo multijugador GBA
  de dos participantes: roles, palabra de 16 bits, recepción, inicio,
  cancelación e IRQ. El núcleo todavía no está conectado a `Game` ni
  supone temporización exacta del cable.
- [x] Añadir Wi-Fi LAN sin USB: el anfitrión anuncia voluntariamente, el
  invitado ve las partidas y elige una, y el anfitrión confirma la conexión.
  Sólo usa la red Wi-Fi seleccionada; también admite IP manual si no aparece
  el anuncio. El descubrimiento del sistema no se confirma con el arnés.
- [x] Añadir el menú de Bluetooth clásico para pares emparejados, con
  permiso explícito, diagnóstico de radio y validación del peer elegido.
  La concesión real del permiso y la radio no se validan en host.
- [x] Probar el adaptador TCP de USB sobre una red IP que Android ya haya
  establecido por cable ([alcance y límites](java/USB-LINK.md)). La JVM
  verificó ida y vuelta, la política de diagnóstico y la compilación con
  Android SDK. Distingue permiso, red, dirección y ruta directa. No crea
  la red ni ofrece un enlace USB-C directo universal.
- [x] Probar una sesión de dos jugadores con rondas numeradas, mensajes
  acotados, cancelación al perder el enlace y reconexión en otro flujo.
  Pasó el intercambio entre dos estados GBA por TCP local sin bloquear el
  hilo de juego.
- [x] Conectar de modo optativo el núcleo al bus SIO del juego y probar
  los registros, interrupción y transferencia iniciada por código ARM
  traducido en dos instancias de `Game` sin ROM, en memoria y por TCP local.
- [x] Simular [Bluetooth y USB IP en el arnés](java/VIRTUAL-LINK.md):
  condiciones de entrada, latencia, fragmentación y cortes, con el
  protocolo real y con trabajadores de I/O sobre streams controlados.
- [x] Ejecutar dos juegos traducidos en modo virtual Bluetooth y USB:
  una trama parcial no dispara IRQ y un corte aborta la ronda sin
  publicar palabras incompletas en los registros del juego.
- [x] Ofrecer diagnóstico y modo anfitrión/invitado USB IP desde el menú,
  con selección de red, dirección manual y confirmación explícita.
- [ ] Ampliar las pruebas de decisiones de permisos, descubrimiento y estado
  del enlace con adaptadores controlados. La compatibilidad física y la
  temporización por bit quedan fuera de la evidencia del arnés.

Mientras el enlace esté activo, mantener la velocidad normal y evitar cargas
de estado, retroceso o trucos hasta tener una política de sincronización probada.
No incluir ni transmitir la ROM original.
