# Desplazamientos ARM por registro: el byte completo de Rs

Cartucho generado: MOVS con LSL, LSR, ASR y ROR, los 256 valores bajos
de Rs (con bit 8 siempre activo), ambos estados iniciales de carry, valores
de signo opuesto y dos reubicaciones de código. El modelo entero de Python
no usa la traducción ni sus helpers; se comparan el resultado, CPSR completo
(incluido V preservado) y Rs intacto. Los casos ROR 0 y múltiplos no nulos de
32 se distinguen aunque produzcan el mismo resultado: solo los segundos
actualizan carry a partir del bit 31. Incluye los cortes de 31/32/33 y 255.

```sh
experiments/arm7-register-shift-edge/check.sh /ruta/mgba_libretro.so --mutation-control
```

Usa únicamente un build de confianza de mGBA 0.10.5. El test compara 4,096
vectores / 12,288 palabras con Java frío, auditado y sin ROM en disco o
empaquetada. El mutante temporal aplica la máscara a ROR demasiado pronto:
cambia solo carry en 7 casos por reubicación. No cambia el traductor.
No demuestra temporización, semántica Thumb ni compatibilidad con un juego.
