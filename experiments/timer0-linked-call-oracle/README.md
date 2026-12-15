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
