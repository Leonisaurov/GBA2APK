# ARM7TDMI: qué se mide y qué falta

El inventario usa los ejes `instruction-encoding` e
`instruction-execution` de la matriz general, sin duplicar su catálogo.
Para listar las pruebas sin ejecutarlas o para medir la revisión actual:

```sh
node tools/check-isa-inventory.js --plan
JAVA_HOME=/ruta/al/jdk node tools/check-isa-inventory.js --verify > /tmp/isa.json
```

El JSON distingue admisión, pruebas ejecutadas, omitidas y fallos. Esta
verificación no abre juegos ni acredita ciclos de CPU, hardware físico o APK.
Los oráculos C son modelos separados del emisor y de la JVM, no trazas de
hardware. La comparación externa de FuzzARM se ejecuta por separado.

## Evidencia y huecos, por familia

| Familia | Evidencia reproducible | Siguiente carencia |
| --- | --- | --- |
| Decodificación | Se barren los 65 536 medios words de 16 bits Thumb: 60 176 codificaciones en el inventario de formatos, sin faltantes ni admisiones externas. En ARM se muestrean 600 pares de palabra y predicado en diez familias, más pruebas negativas para codificaciones posteriores y reservadas. | Generar combinaciones ARM sistemáticas de operandos, especialmente campos que comparten los espacios de ALU, transferencia de estado y media palabra. No equiparar formato admitido con efecto correcto. |
| ALU y predicado | 18 216 estados ARM/Thumb contra C, y 2 560 pruebas ARM con todos los predicados y NZCV cruzados con diez operaciones, incluidas 1 280 inhibidas. La aritmética inmediata Thumb de PC/SP cubre las 4 352 codificaciones y 696 320 estados. | Cruzar todas las formas de operandos, Rn/Rm=PC con y sin desplazamiento por registro, alias origen/destino y valores de frontera de cada operación. Probar excepciones y cambios de modo como contratos distintos. |
| Multiplicación | 150 592 casos contra C en MUL/MLA cortos, largos con y sin acumulación, y MUL Thumb, comparando banderas definidas. | No se midieron banderas arquitectónicamente impredecibles ni ciclos variables por multiplicador. |
| Carga, escritura e intercambio | 576 casos de RAM contra C prueban anchura, extensión y alineación. Transferencias múltiples: 1 680 estados contra C, incluidos 640 ARM condicionales que ejecutan y 640 inhibidos; cuatro direcciones, cuatro alineaciones, alias y listas vacías. Se compara dirección, orden y valor de las palabras de EWRAM, y ningún acceso en los inhibidos. Además hay 768 casos dirigidos de pila Thumb. | Aumentar la matriz de pre/postindexado, +/-offset de registro, writeback y alias operandos. Para fidelidad de bus, añadir trazas por acceso a medios e I/O aparte del estado final. |
| Bancos y excepción | 480 transferencias de bancos de usuario, 40 retornos ARM/Thumb y 2 758 vectores MRS/MSR en siete modos. Se notifican explícitamente 266 accesos no soportados. | No se simulan todas las interacciones de instrucciones con excepción, abortos o comportamiento impredecible. Verificar latencia y solapamiento de bancos con una referencia explícita antes de cambiar el runtime. |
| PC y cambio de ISA | BL Thumb separado, BL ARM predicado, PC relativo y recuperado desde memoria local, interworking ARM/Thumb en casos dirigidos. | No convierte una arista descubierta en garantía sobre todos los destinos que puede producir un programa. Mantener las pruebas acotadas de destinos desconocidos y cubrir los lugares donde el ensamblador recompone PC fuera de los casos actuales. |

## Rutas de ejecución: prioridad de paridad

1. **Mismo opcode, misma CPU, distinta ruta de traducción.** Contrastar los
   mismos estados en código de ROM, banco RAM instalado y relift de una
   reubicación declarada. La prueba `check-arm-block-runtime-parity.sh`
   descubre diferencias del emisor antes de atribuirlas a un juego. Coteja
   escritura de base, carga con alias, listas vacías, bancos y predicado.
   La copia comprobada prueba la JVM sin ROM; el relift declarado usa
   una ROM sintética como referencia por contrato, no datos de un juego.
2. **Efecto arquitectónico y efectos de bus no son lo mismo.** Una prueba
   final de registros y RAM no prueba el número, orden y anchura de
   accesos observados durante la instrucción. La siguiente matriz debe
   separar memoria ordinaria, acceso ordenado a MMIO y eventos entre
   accesos, con un oráculo de bus.
3. **El emisor reiniciable es optativo y limitado.** Admite un subconjunto
   estrecho de stores y ADD/SUB, más algunos finales, en bloques cortos
   totalmente comprobados. Fuera de eso conserva la ruta anterior.
   Probar primero lectura/efecto irreversible frente a pausa; ampliar
   por familia solo después de comparar estados, accesos y reanudación.
   No anunciar fidelidad temporal a partir de este inventario.

Referencias primarias: [manual ARM7TDMI, formatos de instrucciones](https://documentation-service.arm.com/static/5e8e1323fd977155116a3129#page=41)
y [modelo de transferencias múltiples ARM de NanoBoyAdvance](https://github.com/nba-emu/NanoBoyAdvance/blob/master/src/nba/src/arm/handlers/handler32.inl#L511-L622).

## Qué significa «sin interpretar opcodes» en la ruta desligada

- `Program.run` recibe PC y estado ARM/Thumb ya reunidos en una clave.
  Los métodos por bloque se emiten al traducir. Un caso ausente devuelve
  cero; no hay búsqueda del siguiente opcode en los bytes de la ROM o RAM.
  El cursor optativo de checkpoints también busca métodos previamente
  emitidos, esta vez por clave e índice de instrucción.
- `Game` aplica las primitivas de CPU, memoria y dispositivo a las que
  llaman esos métodos. Los bancos de código en RAM comprueban instalación
  y vigencia; ni escribir opcodes válidos ni tener una marca sin una
  entrada emitida hace que una dirección se ejecute.
- Hay primitivas Java escritas a mano, como el trampolín IRQ y el lector
  Flash exacto. En modo desligado el lector Flash sólo se ejecuta si su
  instalación previamente reconocida dejó la marca y el rango preparado.
  Las variantes Flash de copia/verificación usan Java generado y marcas
  acotadas. En el modo **con ROM**, el lector exacto puede comparar dos
  opcodes, y el adaptador histórico de FireRed compara una imagen
  conocida antes de llamar a otro bloque ya traducido. Ese adaptador
  está deshabilitado en modo desligado. Una variante declarada de
  reubicación ARM también puede comprobar igualdad con una de dos
  codificaciones previstas, sin decodificador general.
- La prueba `java/check-detached-no-opcode-fallback.sh` borra la ROM,
  confirma el caso positivo emitido y luego exige rechazo sin cambios en
  los registros para opcodes ARM y Thumb crudos en RAM, una firma Flash
  sin marca y una marca sin bloque Java. Esto acredita el comportamiento
  de esas rutas, no una revisión externa de todo artefacto Android.
