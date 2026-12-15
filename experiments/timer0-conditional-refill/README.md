# Timer0: salto condicional tomado frente a no tomado

`EXPECT_EXACT=1 bash experiments/timer0-conditional-refill/check.sh MGBA_SRC MGBA_STATIC_BUILD`
genera un cartucho sintético, prueba BEQ y BNE con ambas condiciones en ARM y
Thumb, y elimina el cartucho antes de iniciar el Java traducido. Combina dos
ubicaciones, dos prefijos de trabajo, tres ajustes de espera ROM0 sin
prefetch y dos destinos WRAM: 192 observaciones. Un marcador en R4
distingue el camino tomado del secuencial independientemente del contador.

El ejecutor stock mGBA fija CPSR, mide el coste secuencial del salto y
observa el llenado de ambas posiciones de la tubería solo si se toma.
Con las opciones experimentales de límites de media palabra, coste de bus y
recarga de ramas de ambas ISA, se compara el delta de Timer0, además del
destino de control, en las 192 observaciones. La ruta nueva comprueba la
instrucción directamente, conserva la condición y reutiliza solo una entrada
de despacho existente cuyas instrucciones y continuación coinciden. No
crea un despacho duplicado ni cambia el modo normal.

Control negativo: `DISABLE_REFILL=1 EXPECT_BASELINE_GAP=1` conserva las
pruebas, activa los límites de media palabra pero omite la recarga de
ramas. Los 192 intervalos difieren y las 96 ramas no tomadas colapsan en
esta matriz, aunque los destinos de control siguen siendo correctos.

La medición es local a esos bloques y situaciones sin contención. No
acredita precisión global de Timer0, otros operandos o condiciones,
prefetch, DMA, IRQ, saltos de retorno, juegos comerciales ni hardware físico.
