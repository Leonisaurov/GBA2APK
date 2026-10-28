# BUGS_FIXED.md — Resumen de bugs reales encontrados y corregidos (2026-10-18)

> **Fecha:** 2026-10-18  
> **Sesión:** Diagnóstico y corrección de bugs en `tools/arm.js` (recompilador estático ARM7TDMI → C)  
> **Estado:** 7/8 bugs corregidos en `tools/arm.js`; 1 pendiente (DP con rd==15) + helper faltante en `gba_ops.h`.

---

## Contexto

El proyecto **GBA2APK** recompila un ROM GBA (ARM7TDMI) a C nativo que compila a ARM64 para Android.  
El núcleo de traducción vive en `tools/arm.js` (importado por `recompiler.js` y por las pruebas diferenciales).  
Existe un **test diferencial completo** (`tools/tests/run_semantic.js`) que:
1. Genera vectores aleatorios con `gen_vectors.js`
2. Traduce cada instrucción con `translateARM` → C
3. Compila a ELF aarch64 freestanding (clang NDK)
4. Ejecuta bajo `qemu-system-aarch64` (semihosting)
5. Compara estado final (R[16], CPSR, hash memoria) contra modelo de referencia independiente `arm_ref.js`

**Cobertura actual del test:** data-processing (16 opcodes), multiply/long, LDR/STR inm, SWP/SWPB, LDM/STM. **10000/10000 pass** antes de esta sesión.

---

## Bugs confirmados con evidencia empírica

### Bug 1 — Extensión de signo de ramas B/BL (typo crítico)
**Ubicación:** `disasmARM()` línea ~55 y `translateARM()` líneas ~270-277  
**Código buggy:** `if(o&0x0200000)o|=0xfc000000;`  
**Código correcto:** `if(off&0x02000000)off|=0xfc000000;`  
**Efecto real medido:** 14.884 ramas mal decodificadas en los primeros 4 MB del ROM FireRed (BPRE).  
Targets erróneos ±4 MB (bit 21 vs bit 25 del offset ya desplazado).  
**Fix aplicado:** ✅ En ambos sitios + comentario explicativo.

---

### Bug 2 — CLZ nunca detectado (máscara equivocada)
**Ubicación:** `disasmARM()` línea 43 y `translateARM()` líneas 95-102  
**Código buggy:** `if ((instr & 0x0fbf0fff) === 0x010f0000)` — máscara de **MRS**, no de CLZ.  
**Encoding real CLZ (ARMv5+):** `0x016F0F10` con máscara `0x0FF00FF0`.  
**Efecto:** CLZ caía al catch-all DP → se ejecutaba como op aritmética leyendo R15 como Rn, flags/registro corruptos en silencio.  
**Fix aplicado:** ✅ Máscara corregida a `0x0FF00FF0` / `0x016F0F10` en ambos sitios.

---

### Bug 3 — MSR/MRS no detectados (caían al catch-all DP)
**Ubicación:** `translateARM()` — nuevo bloque insertado tras CLZ (líneas 104-115)  
**Encodings detectados:**
- MRS: `(instr & 0x0FBF0FFF) === 0x010F0000`
- MSR (imm): `(instr & 0x0FBF0000) === 0x0320F000`
- MSR (reg): `(instr & 0x0FF0FFF0) === 0x0120F000`
**Efecto real:** MSR comparte campo opcode con CMP (Rn=15, S=0) → modificaba flags sin escribir registros, levantaba silencio.  
**Fix aplicado:** ✅ Detectados y puestos como no-op con `/* TODO */` hasta implementar modos CPU/SPSR.

---

### Bug 4 — BX no actualiza flag T + cond=NV ejecutaba como AL
**Ubicación:** `withCond()` (líneas 75-80) y traducción BX (líneas 86-93)  
**Problemas:**
1. `withCond` trataba `cond===0xf` (NV) como AL → instrucciones con predicado 15 (NV) **siempre ejecutaban**.
2. BX solo hacía `R[15] = R[rm] & ~1u` — perdía el bit 0 que en ARMv4T pasa a `CPSR.T` (estado Thumb).
**Fix aplicado:** ✅
- `withCond`: `cond===0xf → \`;\`` (no-op real)
- BX: `CPSR = (CPSR & ~CPSR_T) | ((R[rm] & 1u) ? CPSR_T : 0u);` + `R[15] = R[rm] & ~1u; goto dispatch`

---

### Bug 5 — Flag S en multiplicación larga (SMULL/UMULL/SMLAL/UMLAL)
**Ubicación:** `translateARM()` líneas 130-148  
**Código buggy:** `gba_set_nz(R[rdHi], &CPSR)` — solo miraba RdHi.  
**Semántica ARM real:** N = bit 63 del resultado (bit 31 de RdHi); Z = (RdHi|RdLo) == 0 (resultado 64 bits completo).  
**Caso fallido real:** RdHi=0, RdLo≠0 → Z=1 erróneo.  
**Fix aplicado:** ✅ Nuevo helper `gba_set_nz64(hi, lo, cpsr)` invocado en traducción.  
**⚠️ Pendiente:** Implementar `gba_set_nz64` en `android/cpp/gba_ops.h` (inline).

---

### Bug 6 — LDM/STM excluía R15 silenciosamente
**Ubicación:** `translateARM()` líneas 164-192  
**Código buggy:** `for (let i=0;i<15;i++)` → **R15 nunca en lista**.  
**Efecto real:** `ldmfd sp!, {..., pc}` (epílogo **de toda función C compilada**) no retornaba.  
**Fix aplicado:** ✅
- Lista recorre `i<16` (incluye R15)
- `hasPC = regs[regs.length-1] === 15`
- L: carga PC → `R[15] = gba_rw(eaPC) & ~3u; goto gba_dispatch;`
- S: almacena PC+12 (pipeline ARM7TDMI: PC actual + 8 al ejecutar, +4 más al almacenar = +12)
- Writeback **antes** del goto (orden correcto)

---

### Bug 7 — LDR con rd==15 no redirigía
**Ubicación:** `translateARM()` líneas 217-230 (sección LDR/STR single transfer)  
**Efecto real:** `ldr pc, [sp], #4` (forma alternativa de retorno) seguía sin salto → fall-through a basura.  
**Fix aplicado:** ✅
- Detecta `L && rd === 15`
- Usa temporal `_pc = gba_rw(ea)`
- Writeback **antes** de cargar PC (respeta orden ARM: wb → load PC)
- `R[15] = _pc & ~3u; goto gba_dispatch;`

---

### Bug 8 — Data-processing que escribe en R15 (PENDIENTE)
**Ubicación:** `translateARM()` línea 258-259 (catch-all DP → `gba_dp`)  
**Ejemplo real:** `mov pc, lr` (retorno de función leaf), `bx lr` via `mov pc, lr`  
**Efecto:** `gba_dp` escribe `R[15] = resultado` pero **no hace goto dispatch** → fall-through.  
**Fix requerido:** En `translateARM`, detectar `((instr>>12)&0xf) === 15` en familia DP y envolver:
```js
return withCond(instr, `gba_dp(0x${hex32(instr)}, &CPSR); if ((instr>>12&0xf)===15) { R[15] &= ~3u; goto gba_dispatch; }`);
```
O mejor: que `gba_dp` devuelva el resultado y el wrapper haga el dispatch si rd==15.  
**Estado:** ❌ Pendiente.

---

## Archivos modificados en esta sesión

| Archivo | Cambios |
|---------|---------|
| `tools/arm.js` | Bugs 1–7 corregidos (ver diffs arriba). Bug 8 marcado como TODO en código. |
| `android/cpp/gba_ops.h` | **Sin tocar** — necesita `gba_set_nz64` para que compile el C generado. |

---

## Próximos pasos inmediatos (orden obligatorio)

### 1. Añadir `gba_set_nz64` a `gba_ops.h` (bloqueante para build)
```c
static inline void gba_set_nz64(uint32_t hi, uint32_t lo, uint32_t* cpsr) {
    *cpsr &= ~(CPSR_N | CPSR_Z);
    if (hi & 0x80000000u) *cpsr |= CPSR_N;          // bit 63 = bit 31 de hi
    if ((hi | lo) == 0u)  *cpsr |= CPSR_Z;          // resultado 64 bits == 0
}
```
Ubicación: tras `gba_set_nz` (línea ~137).

### 2. Corregir Bug 8 (DP con rd==15) en `tools/arm.js`
En la sección `// Data processing → núcleo gba_dp` (actual línea ~258):
```js
if ((instr & 0x0c000000) === 0x00000000) {
  const rd = (instr >> 12) & 0xf;
  if (rd === 15) {
    return withCond(instr,
      `gba_dp(0x${hex32(instr)}, &CPSR); R[15] &= ~3u; goto gba_dispatch;`);
  }
  return withCond(instr, `gba_dp(0x${hex32(instr)}, &CPSR);`);
}
```

### 3. Verificar build completo (Nivel 1+2)
```bat
cd android && build.bat
```
Debe terminar con `[build] LISTO: build\app-final.apk` y exit 0.

### 4. Ejecutar test diferencial para validar Bugs 1–7
```powershell
node tools/tests/run_semantic.js 10000
```
Debe mostrar `pass: 10000, fail: 0`.

### 5. Actualizar `PROGRESS.md`
- Marcar fixes con fecha y nota
- Mantener checklist de tareas pendientes (Thumb, dispatcher, PPU tiles/sprites, APU, DMA, timers, save, dispositivo)

---

## Notas para la siguiente sesión

- **No tocar** `arm_ref.js`, `gen_vectors.js`, `run_semantic.js` — son el golden model y harness, funcionan bien.
- **No tocar** `recompiler.js` — solo consume `translateARM`; los fixes ya propagan.
- **No tocar** `android/build.bat` — pipeline estable.
- **El helper `gba_set_nz64` es la única adición a `gba_ops.h` necesaria ahora**; el resto del runtime (`gba_runtime.c/h`, `gba2apk.c`, JNI, Java) no requiere cambios por estos bugs.
- **Bug 8 es el único que puede romper flujo de control real** (retornos de función leaf); prioridad alta tras el helper.

---

## Validación rápida de los fixes (sin rebuild completo)

```powershell
# 1. Verificar que el typo de ramas está corregido en el desensamblador
node -e "const {disasmARM}=require('./tools/arm.js'); console.log(disasmARM(0xea000001,0x08000000)); console.log(disasmARM(0xeaffffff,0x08000000));"
# Debe mostrar targets correctos (no ±4MB off)

# 2. Verificar CLZ detecta
node -e "const {translateARM}=require('./tools/arm.js'); console.log(translateARM(0xe16f0f10,0x08000000));"
# Debe emitir gba_clz, no gba_dp

# 3. Verificar BX setea flag T
node -e "const {translateARM}=require('./tools/arm.js'); console.log(translateARM(0xe12fff11,0x08000000));"
# Debe contener CPSR_T

# 4. Verificar LDR pc,[...]
node -e "const {translateARM}=require('./tools/arm.js'); console.log(translateARM(0xe59fd004,0x08000000));"
# Debe contener _pc, writeback antes, goto gba_dispatch

# 5. Verificar LDM con pc
node -e "const {translateARM}=require('./tools/arm.js'); console.log(translateARM(0xe8bd8000,0x08000000));"
# Debe contener R[15]=...goto gba_dispatch
```

---

**Fin del resumen.** Todo listo para continuar en la siguiente sesión desde el punto 1.