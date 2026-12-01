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

## Controles, estados y trucos

- [ ] Pausar y reanudar desde el juego, además de la pausa ya existente al
  enviar la app de Android a segundo plano.
- [ ] Guardar y cargar estados instantáneos en tres slots independientes.
  Validar versión, identidad del juego, integridad y recuperación después de
  cerrar la app. No sustituir ni sobrescribir el guardado normal del juego.
- [ ] Retroceder con un historial acotado y añadir avance rápido sin que el
  guardado ordinario ni el audio queden en un estado incoherente.
- [ ] Admitir códigos de trucos locales en formatos verificados. Mantenerlos
  desactivados por defecto; no ejecutar códigos no reconocidos.

Este árbol cuenta con puntos de control en el arnés JVM. No son slots de la
app ni prueban que el guardado instantáneo de Android esté disponible.

## Enlace local entre dos juegos

- [ ] Recuperar el protocolo multijugador GBA de dos participantes y verificar
  los intercambios que inicia el propio juego; no basta con conectar dos apps.
- [ ] Recuperar el transporte Wi-Fi local. El prototipo anterior intercambió
  datos entre dos procesos de una computadora con TCP local, también con
  LinkCable_basic. Eso no fue una prueba por Wi-Fi entre dos teléfonos.
- [ ] Añadir Bluetooth como transporte alternativo para el mismo protocolo y
  comprobar emparejamiento, pérdida de conexión, reconexión y sincronización.
- [ ] Probar por separado cada transporte en dos teléfonos Android con una
  ROM pública de prueba y luego verificar un intercambio real en un juego
  compatible. Bluetooth no se ha implementado en la revisión actual.

Mientras el enlace esté activo, mantener la velocidad normal y evitar cargas
de estado, retroceso o trucos hasta tener una política de sincronización probada.
No incluir ni transmitir la ROM original.
