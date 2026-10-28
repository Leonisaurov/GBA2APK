#ifndef GBA_RUNTIME_H
#define GBA_RUNTIME_H

/*
 * Runtime de hardware para el código recompilado estáticamente.
 * La CPU NO se emula: el código del juego se recompila a ARM64.
 * Esta capa implementa la memoria mapeada de GBA y el hardware
 * (PPU, APU, DMA, timers, save) que es inevitable reimplementar.
 */

#include <stdint.h>

/* Núcleo semántico de la CPU (shifter, data-processing, flags, condiciones).
 * Compartido entre el runtime real y el harness de pruebas. */
#include "gba_ops.h"

#define GBA_W 240
#define GBA_H 160

/* Registros de CPU (definidos en el C recompilado; declarados en gba_ops.h) */

/* Llamadas al BIOS (SWI) — implementadas en el runtime de hardware */
void gba_swi(uint32_t num, uint32_t addr);
void gba_swi_enter(uint32_t num, uint32_t addr);
void gba_bios_swi_return(void);
#define GBA_BIOS_RETURN_KEY 0x00000019u   /* vector BIOS 0x18 | Thumb: retorno de SWI */
/* El BIOS no devuelve de SoftReset (SWI 00h). El servicio pone esta bandera y
 * el dispatcher, al verla, re-arranca en vez de continuar: si continuara, el
 * `SWI 0; BX LR` de los ROM ejecutaría el BX con R14 ya borrado por el propio
 * reset y saltaría a 0x00000000. (RegisterRamReset — SWI 01h, el que FireRed
 * llama al arranque con R0=0xFF — sí devuelve por el vector.) */
extern uint32_t gba_reset_requested;

/* IRQ con entrada diferida al límite de bloque (ver gba_runtime.c): el
 * dispatcher consume gba_irq_due antes de buscar el bloque, y detecta el
 * `BX LR` final del IntrMain contra gba_irq_exit_key para hacer el retorno
 * delegado al BIOS (restaurar SPSR/bancos). */
extern uint32_t gba_irq_due;
extern uint32_t gba_irq_exit_pending;
extern uint32_t gba_irq_exit_key;
void gba_irq_exit(void);
/* Guarda del despacho de IntrMain (agbsdk InterruptMain): si el callback que va
 * a saltar el `BX R0` del blob no es una dirección con código posible (la tabla
 * del juego aún sin inicializar), devuelve por el thunk BIOS en vez de saltar.
 * 1 = el dispatcher debe continuar; 0 = destino válido, despachar normal. */
uint32_t gba_intr_dispatch_guard(uint32_t key);

/* Acceso a memoria mapeado (reemplaza a las instrucciones LDR/STR) */
uint8_t  gba_rb(uint32_t a);
uint16_t gba_rh(uint32_t a);
uint32_t gba_rw(uint32_t a);
void     gba_wb(uint32_t a, uint8_t v);
void     gba_wh(uint32_t a, uint16_t v);
void     gba_ww(uint32_t a, uint32_t v);
/* alias de tamaño palabra/media para el código LDM/STM */
static inline uint32_t gba_rw_l(uint32_t a){ return gba_rw(a); }

/* Control de flujo recompilado */
void gba_goto(uint32_t addr);

/* E/S de hardware (IO registers) */
void gba_io_write(uint32_t addr, uint32_t val, int size);
uint32_t gba_io_read(uint32_t addr, int size);

/* PPU */
void gba_render(void);

/* Inicialización / frame */
void gba_runtime_init(uint8_t* rom, uint32_t size);
void gba_runtime_frame(void);
uint16_t* gba_get_fb_ptr(void);

/* Código recompilado: arranque y ejecución por frame (definidos en
 * generated/recompiled.c) */
void gba_recomp_start(void);
void gba_run_recompiled(void);

/* Hooks que llama el dispatcher por bloque ejecutado / por vblank.
 * Implementados en gba_runtime.c (timers/DMA/interrupciones). */
void gba_hw_advance(uint32_t cycles);
void gba_hw_vblank(void);

/* Modos de banco del CPU / excepciones (Fase 2) */
void gba_cpu_banks_init(void);
void gba_cpu_switch_mode(uint32_t mode);
void gba_exception_return(uint32_t pcval);
uint32_t gba_dp_exc(uint32_t instr);   /* DP con Rd=15 (retorna al dispatcher) */
uint32_t gba_mrs(int spsr);
void gba_msr(uint32_t val, uint32_t fields, int use_spsr);
void gba_check_irq(void);
void gba_raise_irq(uint32_t bit);      /* bit: 0 vblank,1 hblank,2 vcount,3 swi... */

/* Dispatcher definido en generated/recompiled.c (bombeado por SWI de espera) */
void gba_exec_quantum(void);
void gba_recomp_restart_entry(void);

/* Save (Fase 5) y audio Direct Sound (Fase 6), usados por JNI */
void gba_set_save_path(const char* path);
void gba_save_flush(void);
int  gba_audio_drain(uint8_t* dst, int maxbytes);
uint32_t gba_audio_rate(void);

/* Trazas del dispatcher: solo en el harness de pruebas (GBA_NO_FILE) y solo si
 * se pide GBA_TRACE (las pruebas las activan con GBA2APK_TRACE=1). Sin trazas
 * un QEMU colgado es opaco, así que es un switch de depuración, no de producto. */
#if defined(GBA_NO_FILE) && defined(GBA_TRACE)
void gba_dbg_trace(uint32_t pc, uint32_t cycles);
void gba_boot_trace(uint32_t key, uint32_t n);
#else
#define gba_dbg_trace(a, b) ((void)0)
#define gba_boot_trace(a, b) ((void)0)
#endif

#endif
