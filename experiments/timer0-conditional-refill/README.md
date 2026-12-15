# Timer0: salto condicional tomado frente a no tomado

`bash experiments/timer0-conditional-refill/check.sh MGBA_SRC MGBA_STATIC_BUILD`
genera un cartucho sintético, prueba BEQ y BNE con ambas condiciones en ARM y
Thumb, y elimina el cartucho antes de iniciar el Java traducido. Combina dos
ubicaciones, dos prefijos de trabajo, tres ajustes de espera ROM0 sin
prefetch y dos destinos WRAM: 192 observaciones. Un marcador en R4
distingue el camino del salto del camino secuencial de forma independiente
de los contadores.

El ejecutor stock mGBA fija el CPSR, mide el ciclo del salto y contrasta el
resultado con el coste secuencial de la instrucción más el llenado de las
dos posiciones de la tubería **solo si se tomó el salto**. El marcador de
control coincide en las 192 observaciones, pero ningún intervalo de
Timer0 coincide con el Java actual, aun con las opciones experimentales
de acceso a medio ancho y recarga directa: las 96 ramas no tomadas
colapsan ambas lecturas al mismo valor en Java; las 96 tomadas avanzan,
pero con un coste incorrecto que depende de ISA, RAM y ajustes de espera.
`EXPECT_BASELINE_GAP=1` verifica esos números para la línea base.
Sin esa variable la prueba sigue registrando diferencias para poder validar
cambios futuros.

Es un diagnóstico reproducible, no una corrección de Timer0. No cambia el
traductor ni prueba desfase absoluto, prefetch, DMA concurrente, IRQ,
un juego comercial o hardware físico.
