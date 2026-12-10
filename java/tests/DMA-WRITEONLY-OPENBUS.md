# Lecturas de registros de dirección DMA: prueba de autoridad pendiente

DMAxSAD y DMAxDAD se programan por escritura; devolver al juego la
dirección programada no equivale a leer el bus. La regla comprobada para
CNT_L (cero) y las máscaras de CNT_H no se aplican a SAD/DAD. Este
documento y el arnés son diagnósticos; no cambian el traductor.

## Reproducción y límite del oráculo

```sh
python3 tools/tests/dma-writeonly-openbus-oracle.py /ruta/mgba_libretro.so
```

Se carga una ROM sintética original en memoria y se extraen sólo palabras
publicadas por el propio programa. La comparación no usa direcciones
internas de la estructura de mGBA. El programa escribe una dirección
distintiva y ejecuta las lecturas de SAD/DAD en las tres regiones:

- 1,728 observaciones ordinarias: tres regiones de ejecución (ROM, EWRAM,
  IWRAM), ARM y ambas fases Thumb respecto a palabra, acceso de 8/16/32
  bits y sus cuatro posiciones de byte, ambos registros de cuatro
  canales y dos secuencias de instrucciones alrededor de la lectura.
  El cartucho copia y reemplaza los bytes ejecutados para cada variante
  en la misma dirección de cada banco RAM. Un cero fijo, el eco de la
  dirección programada y una tabla por PC no explican esas diferencias.
- Nueve controles de salto: se cambia el segundo dato que se trae al
  procesador aunque un salto posterior evita ejecutarlo. Autorizar la
  arista del salto no basta para conocer ese valor del bus.
- Tres pares DMA/no DMA: mismos PC, opcodes y registro consultado. La
  instrucción inmediatamente anterior programa el mismo contador con
  DMA3 habilitado o deshabilitado. Sólo en el primer caso ocurre la
  copia (destino con palabra distintiva frente al valor de control
  intacto) y el valor leído cambia de prefetch al resultado de DMA.
  Esto prueba que la misma metadata no determina el valor a solas.

Los modelos de las comparaciones reproducen un resultado observable
de mGBA, no una medición de tiempos del hardware. Para estos SAD/DAD,
el modelo del emulador [GBALoadBad y las lecturas de E/S del núcleo GBA](https://github.com/mgba-emu/mgba/tree/master/src/gba)
aporta la mitad baja del valor de prefetch o DMA a cada lectura
alineada de media palabra. El acceso de 8 bits escoge uno de esos
bytes; el de 16 rota si la dirección es impar; el de 32 combina las
dos mitades y rota por posición de byte. ARM toma la segunda palabra
traída y Thumb toma la segunda media palabra salvo fase 2 de IWRAM,
que toma la primera. No se afirma que esta aproximación sirva para
OAM/BIOS, cierres de banco, prefetch interferido o cambios en tiempos
de DMA. Una rotación impar de LDRH no es garantía portable de ARMv4T.
Este oráculo optativo requiere un núcleo externo y no es un gate que
afirme compatibilidad del traductor.

## Qué puede convertir el traductor de antemano

En un sitio que ya se decodifica, `tools/recompiler.js` conserva la
dirección original y consume la instrucción en bytes. La emisión
`tools/java_backend.js` ya distingue PC de origen y destino reubicado
al producir `fetchTick`; esa contabilidad no guarda datos de
instrucciones pendientes. Por lo tanto:

1. Una regla futura podría adjuntar **sólo** las porciones de dato
   necesarias como constantes de una operación traducida, después
   de demostrar una lectura exacta de SAD/DAD y los intervalos fuente
   de las dos traídas. Debe registrar origen, ancho, modo, versión
   demostrada y PC ejecutado (que determina región y fase, no la
   identidad por título). El backend no necesita una tabla de
   lectura de ROM, los bytes de toda una página ni un intérprete.
2. En ROM inmutable el traductor conoce los bytes originales, pero
   el sucesor del CFG no identifica necesariamente el dato traído.
   Una expectativa inicial conservadora es exigir intervalos
   contiguos con propiedad demostrada. Si la segunda traída cae en
   datos saltados, un literal vecino o una frontera sin dueño, no
   atribuir esa autoridad sólo al bloque ni leer la ROM luego.
3. Para EWRAM/IWRAM, usar la procedencia de una **instalación exacta**
   o negarse. `Game.installTypedRamBank` marca intervalos de código
   preparado y datos no disponibles; no deja los opcodes como
   lecturas ordinarias de RAM. Sus marcas y `requireStartupCode`
   del opcode actual no demuestran por sí solas que los dos próximos
   fragmentos son del mismo donante. Una eventual concesión tendría
   que verificar por versión de imagen los bytes de traída, cubrir
   ambas fases por dirección física y cesar ante una escritura
   vecina o por su espejo, incluyendo las reanudaciones. El arnés
   sobreescribe dos imágenes en un mismo destino; no afirma que la
   salida actual traduzca esas instalaciones arbitrarias.
4. El modelo de registros/CPU y el estado del bus son dos pruebas
   separadas. Los gemelos del arnés descartan escoger siempre una
   constante. `Game.dmaReadLatch` es por canal y sirve para una
   transferencia; no es un comprobante de que un dato todavía
   gobierne el bus de la CPU al ejecutar el siguiente acceso. Una
   implementación necesitaría un modelo de actividad y ventana real
   o una prueba de que esa ventana no puede ocurrir, además de
   declarar cuándo no lo puede decidir. Las lecturas condicionales
   no ejecutadas no deben consultar esa autoridad ni alterar estado.

Si faltan esas pruebas, no promover el eco actual, una lectura de
valor cero ni este arnés a soporte general de bus abierto. Antes de
tocar producción, mantener negativos de solapamiento y cambio de
donante, dirección y ancho, DMA anterior con y sin efecto,
IRQ/retornos y dos disposiciones de prueba comparables por región.
Cotejar con hardware o trazas independientes cuando sea viable.

## Ventana dinámica: primera regla candidata y límite de la referencia

```sh
python3 tools/tests/dma-openbus-window-oracle.py /ruta/mgba_libretro.so
```

Este segundo arnés usa únicamente código ejecutado en ROM inmutable,
cuatro canales, ambos anchos de DMA, una o dos unidades desde IWRAM a
EWRAM, y carga alineada de media palabra de SAD en *otro* canal.
Cruza ARM y las dos fases de Thumb con tres corredores: lectura
inmediatamente después de activar, un NOP interpuesto y un salto
tomado que descarta la secuencia de instrucciones traídas. Cada caso
se ejecuta sin DMA, con DMA y al volver al mismo PC con DMA desactivado.
Las 432 observaciones comprueban las unidades escritas y las palabras
vecinas: el NOP o el salto no suprimen la transferencia.

En la referencia probada, 48 lecturas consecutivas a un DMA real
reciben la mitad baja de *su última unidad*, y 336 controles reciben
la mitad baja de la instrucción traída. Se deja sin clasificar el
corredor directo que vuelve a entrar al mismo PC después de un DMA
anterior: su lectura con el DMA deshabilitado no tuvo efecto en el
destino, pero el valor no siguió la regla normal de prefetch de mGBA
en 48 observaciones. Sólo una coincidió con el último dato del DMA.
En el núcleo probado, la elección de bus por igualdad del PC usa un
marcador de planificación; el procesamiento de eventos también
actualiza el bus a partir de prefetch. Esto explica por qué una
suposición sobre la identidad del evento o persistencia del dato
sería insegura; no es una afirmación de que el hardware real haga
esto, ni una regla según el valor numérico del PC.

Un candidato futuro para el arnés desligado podría admitir sólo un
camino fresco y demostrablemente lineal con IRQ excluidas, una
transferencia inmediata ordinaria desde RAM materializada, destino
RAM acotado y sin arbitraje, y el siguiente load verificado en modo
y flujo. La autoridad sería un comprobante efímero de **esa
terminación concreta**, con captura del dato de la última unidad y
su anchura, no el registro de dirección ni un sitio de código fijado.
Sin activación real y tras cualquier discontinuidad, el modelo no
puede optar por prefetch salvo que se prueben la ruta y las dos
lecturas de instrucción, y se descarte una transferencia concurrente
o pasada que aún afecte la ventana. Una revisita al mismo PC sin
una prueba renovada no hereda el comprobante. Por ahora no se admite
el temporizador, la contención, IRQ/retornos, escrituras concurrentes,
DMA inválido o incompleto, ni reanudación desde un estado intermedio;
estos casos requieren evidencia adicional. No hay cambios de salida
ni nueva implementación de bus en el runtime.

## Una excepción separa dos instrucciones contiguas

```sh
python3 tools/tests/dma-openbus-irq-oracle.py /ruta/mgba_libretro.so
```

Este tercer oráculo usa un cartucho original y el BIOS de referencia
de mGBA, no una ROM de juego. En 24 pares (ARM, las dos fases Thumb,
los cuatro canales y los dos anchos), un Timer0 ya armado vence
durante un DMA inmediato largo de 64 unidades entre dos bancos RAM.
El DMA hace una transferencia real en ambos casos. La carga LDRH que
lee el SAD de otro canal está **inmediatamente después** de la
instrucción que activa el DMA. En un lado se permite entrar en IRQ;
en el otro, IME mantiene pendiente la misma solicitud. El manejador
comprueba IF y SPSR y guarda el PC exacto de retorno leído del marco
que dejó el BIOS de referencia. Ese PC debe ser el LDRH, no un
NOP ni una instrucción posterior. Sin IRQ ejecutada se observa la
última unidad del DMA; con auténtica excepción y retorno, se observa
prefetch. Desactivar sólo la solicitud de IRQ de Timer0, manteniendo
el temporizador en marcha y la transferencia, reproduce la lectura
del DMA en otros 24 controles.

Otros 120 pares usan en cambio la IRQ propia de un DMA de una
unidad y varían la separación hasta la carga. El PC guardado
clasificó 64 IRQ después de la lectura y 56 antes; habilitar o
tener pendiente la solicitud no basta para afirmar que el retorno
afectó a la lectura. Las 288 filas verifican el destino y los
vecinos del DMA, además de la entrada o no entrada del manejador,
el modo interrumpido y los flags de la fuente cuando corresponden.

Esta evidencia favorece ligar un comprobante de bus a una ruta
dinámica **sin excepción interpuesta**, no sólo al PC, los opcodes,
la última unidad y el hecho de que el DMA se terminó. Una futura
prueba debe invalidar esa autoridad ante la entrada de una
excepción y no heredarla automáticamente al volver. El umbral de
instrucciones de la tabla de control es un dato del oráculo mGBA
probado; no certifica tiempos de hardware, otros BIOS, latencias
de prioridades ni una implementación Java del estado del bus.
