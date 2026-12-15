# Timer0: llamadas enlazadas a una hoja y retorno por BX LR

```sh
EXPECT_BASELINE_GAP=1 bash experiments/timer0-linked-call-oracle/check.sh MGBA_SRC MGBA_STATIC_BUILD
```

Requiere mGBA stock en el commit fijado por el arnés, sin modificaciones,
su biblioteca estática, Node, Java y C. El cartucho es sintético, se genera
en una carpeta temporal y se borra antes de iniciar el Java traducido.
No se utiliza ningún juego ni estado externo.

La matriz combina dos ubicaciones de código en WS0, dos longitudes de
trabajo, ARM BL y el par Thumb BL, tres WAITCNT sin prefetch y salidas
IWRAM/EWRAM. En cada caso enlazado, la hoja copia el LR arquitectónico a
R4, retorna con BX LR y el llamador lee Timer0 por segunda vez. El control
sustituye la llamada por NOP del mismo ancho total, sin visitar la hoja.
El marcador final es igual en ambos motores; el LR debe identificar
la continuación exacta y, en Thumb, contener su bit de estado. El
ejecutor stock cuenta por separado el coste de la llamada y de BX LR
e impone su fórmula de recarga WS0 sobre los ciclos de cada paso.

* Coinciden los 96 recorridos de control y sus valores de LR; no colapsan
  las lecturas de temporizador. Los 48 controles sin llamada coinciden
  ciclo por ciclo.
* En los 48 recorridos enlazados hay 44 discrepancias en el intervalo.
  Stock menos Java mide +12 o +8 ciclos en ARM; en Thumb mide
  −2, −1, 0, +1, +2 o +4. El destino WRAM cambia el resultado Thumb
  en dos ciclos con el mismo código y el mismo ajuste de ROM.
* `EXPECT_EXACT=1` se puede usar para exigir paridad de los intervalos
  tras un cambio futuro. El modo normal no se modifica; el arnés usa
  los límites y costes de bus experimentales y las opciones existentes
  de recarga de salto/llamada.

El intervalo observado incluye la ida y el retorno. Esta matriz no
atribuye toda la diferencia a una sola instrucción ni establece una
constante de corrección, precisión general de Timer0 o comportamiento
en silicio. No prueba retornos con cambio de ISA, prefetch, DMA o IRQ.

## Tres lecturas para separar entrada y retorno

```sh
SPLIT=1 EXPECT_SPLIT_GAP=1 bash experiments/timer0-linked-call-oracle/check.sh MGBA_SRC MGBA_STATIC_BUILD
```

Inserta la segunda lectura dentro de la hoja y una tercera después
de volver al llamador. Usa 2 o 4 NOP por tramo. El control replica
la misma secuencia de anchos e instrucciones de bus, incluida la
lectura intermedia, pero sustituye BL y BX por NOP del mismo ancho
total. En stock, restar este control del caso enlazado detecta una
recarga independiente en cada intervalo. La fórmula coincide con
el coste de cada paso aislado en stock. No confunde el coste sumado
de ida y vuelta con el coste de un solo salto.

Los 48 controles lineales coinciden en los dos intervalos. En los
48 enlazados, Java siempre mide corto el primer intervalo; en el
segundo puede medir corto, largo o exacto. Ejemplo ARM, WAITCNT 0,
salida EWRAM: con longitud 2 las diferencias stock menos Java
son +18 y +3; con longitud 4 son +30 y −9. Aumentar la longitud
desplaza la diferencia entre ambos intervalos sin alterar su suma,
exactamente dos unidades de instrucción secuencial en todos los
pares ARM y Thumb. Es un error de atribución temporal visible para
la lectura intermedia, no una prueba de que el coste incorrecto
esté en una instrucción particular. El arnés ejecuta una
observación distinta de la de dos lecturas y no fusiona sus
mediciones ni fija una corrección.
