# Validación de arranque del candidato 0.1.1

No confundir el candidato con la beta 0.1.0 entregada. En la versión previa,
un fallo al inicializar audio impedía entrar al bucle de dibujo; después
el hilo de la consola quedaba bloqueado durante la espera de cierre. La
ruta gráfica tampoco comprobaba los resultados de creación de ventana,
renderer o textura. Eso explica rutas posibles a una pantalla negra, no
identifica por sí solo lo que ocurrió en el teléfono que probó Esmeralda.

El candidato separa audio y video, sincroniza un búfer de píxeles de la CPU,
prueba alternativas de renderer y comunica la fase de arranque. El audio
sigue siendo opcional; si falla no debe bloquear el juego.

Pruebas separadas:
- startup-control-test.py: seis contratos del código nativo de control.
- software-player/run.sh: mGBA y SDL real en Linux, ruta silenciosa forzada,
  imagen esperada y menú táctil mediante eventos SDL. No es Android.
- smoke-maker.py: requisito Android. SAF real, Player firmado e instalado,
  cuadro rojo, A visible, toque que vuelve el juego azul, reinicio con cuadro
  verde y mismo control. La prueba usa una ROM sintética propia.
- CI prueba dos rutas, audio normal e inicialización de audio forzada a
  fallar. No es prueba de una ROM comercial ni de hardware físico.
