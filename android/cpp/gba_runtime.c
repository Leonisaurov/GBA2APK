#include "gba_runtime.h"
#include <stdlib.h>
#include <string.h>
#include <stdio.h>

/* ---- matemáticas mínimas propias (evita depender de libm en el .so) ---- */
#define GBA_PI 3.14159265358979323846
static double gba_sin(double x) {
    /* reducir a [-π, π] por resto manual y Taylor (suficiente para fixed-point 8.8) */
    while (x >  GBA_PI) x -= 2.0 * GBA_PI;
    while (x < -GBA_PI) x += 2.0 * GBA_PI;
    double t = x, r = x, x2 = x * x;
    for (int n = 1; n <= 8; n++) { t *= -x2 / ((2.0*n) * (2.0*n + 1.0)); r += t; }
    return r;
}
static double gba_cos(double x) { return gba_sin(x + GBA_PI / 2.0); }
static double gba_atan(double x) {
    /* atan por reducción a |x|<=0.4142 con identidades + Taylor */
    int sgn = 0, swap = 0, shift = 0;
    if (x < 0) { sgn = 1; x = -x; }
    if (x > 2.414213562) { x = 1.0 / x; swap = 1; }
    else if (x > 0.414213562) { x = (x - 1.0) / (x + 1.0); shift = 1; }
    double x2 = x * x, t = x, r = x;
    for (int n = 1; n <= 24; n++) { t *= -x2; r += t / (2.0 * n + 1.0); }
    if (swap) r = GBA_PI / 2.0 - r;
    else if (shift) r += GBA_PI / 4.0;
    if (sgn) r = -r;
    return r;
}
static double gba_atan2(double y, double x) {
    if (x > 0) return gba_atan(y / x);
    if (x < 0) return y >= 0 ? gba_atan(y / x) + GBA_PI : gba_atan(y / x) - GBA_PI;
    return y > 0 ? GBA_PI / 2 : (y < 0 ? -GBA_PI / 2 : 0);
}
static int64_t gba_llround(double v) { return (int64_t)(v + (v >= 0 ? 0.5 : -0.5)); }
static double gba_round(double v) { return (double)gba_llround(v); }
#define cos(x) gba_cos(x)
#define sin(x) gba_sin(x)
#define atan(x) gba_atan(x)
#define atan2(y,x) gba_atan2(y,x)
#define round(x) gba_round(x)
#define llround(x) gba_llround(x)

/* persistencia de archivos deshabilitada en el harness de arranque (QEMU) */
#if defined(GBA_NO_FILE) && defined(GBA_TRACE)
/* Canales de diagnóstico del arranque, leídos por tools/tests/rom_smoke.js al
 * cerrar cada frame:
 *   xring  — últimas N transiciones (clave anterior → clave despachada)
 *   wr     — últimas N escrituras <0x04000000 con la clave del bloque autor
 *   w1     — histórico PERMANENTE de las escrituras que importan: la tabla de
 *            handlers de IntrMain (0x03003500-0x03003700) y INTRT (0x03007FFC).
 *            Se guarda también R[15] a la ENTRADA del bloque, porque dentro de
 *            un bloque R[15] no cambia y no identifica nada. */
#define GBA_XRING 16u
uint32_t gba_xring[GBA_XRING][2];
uint32_t gba_xring_i = 0;
#define GBA_RD_RING 24u
uint32_t gba_rd_a[GBA_RD_RING], gba_rd_v[GBA_RD_RING], gba_rd_k[GBA_RD_RING];
uint32_t gba_rd_i = 0;
#define GBA_WR_RING 16u
uint32_t gba_wr_a[GBA_WR_RING], gba_wr_v[GBA_WR_RING], gba_wr_k[GBA_WR_RING];
uint32_t gba_wr_i = 0;
#define GBA_W1_RING 32u
uint32_t gba_w1_k[GBA_W1_RING], gba_w1_v[GBA_W1_RING], gba_w1_n[GBA_W1_RING];
uint32_t gba_w1_e[GBA_W1_RING];                 /* R[15] de entrada al bloque autor */
uint32_t gba_w1_i = 0;
/* Canal `bz` — base del InterruptMain del juego (agbsdk): lee [0x03007438] y
 * luego camina registros de 24 bytes en [base+0] (callback+tipo), [base+8]
 * (bandera, halfword) y [base+0x14] (siguiente). Con base=0 o base envuelta
 * (26 bits, EWRAM espejo de 256K) el callback sale del espejo BIOS/VRAM y el
 * arranque no pasa de ahí. Se guarda también R[12] (el desplazamiento de
 * registro efectivo) y CPSR, que el `bz` posterior permite leer. */
#define GBA_BZ_RING 16u
uint32_t gba_bz_a[GBA_BZ_RING], gba_bz_v[GBA_BZ_RING], gba_bz_k[GBA_BZ_RING];
uint32_t gba_bz_r12[GBA_BZ_RING], gba_bz_cpsr[GBA_BZ_RING];
uint32_t gba_bz_i = 0;
#define GBA_W2_RING 16u
uint32_t gba_w2_a[GBA_W2_RING], gba_w2_v[GBA_W2_RING], gba_w2_k[GBA_W2_RING];
uint32_t gba_w2_e[GBA_W2_RING];
uint32_t gba_w2_i = 0;
static void gba_bz_ring(uint32_t a, uint32_t v) {
    extern uint32_t gba_last_key;
    uint32_t s = gba_bz_i % GBA_BZ_RING; gba_bz_i++;
    gba_bz_a[s] = a; gba_bz_v[s] = v; gba_bz_k[s] = gba_last_key;
    gba_bz_r12[s] = R[12]; gba_bz_cpsr[s] = CPSR;
}
static void gba_wr_ring(uint32_t a, uint32_t v) {
    if (a < 0x04000000u) {                     /* ¿quién escribió ese puntero? */
        extern uint32_t gba_last_key;
        gba_wr_a[gba_wr_i % GBA_WR_RING] = a;
        gba_wr_v[gba_wr_i % GBA_WR_RING] = v;
        gba_wr_k[gba_wr_i % GBA_WR_RING] = gba_last_key;
        gba_wr_i++;
        if (a == 0x03007ffcu || (a >= 0x03003500u && a < 0x03003700u)) {
            /* circular: lo que importa es el ÚLTIMO escritor (la tabla de IntrMain
             * se copia correcta desde 0x081e9f98 y más tarde alguien la pisa) */
            uint32_t s = gba_w1_i % GBA_W1_RING; gba_w1_i++;
            gba_w1_k[s] = gba_last_key; gba_w1_v[s] = v;
            gba_w1_n[s] = a; gba_w1_e[s] = R[15];
        }
        /* escrituras del InterruptMain sobre sus registros, y de cualquiera que
         * escriba en el espejo BIOS bajo 0x100 (base nula ⇒ pisa vectores) */
        if (a < 0x00000100u || a == 0x03007438u || a == 0x0300743cu) {
            gba_bz_ring(0x80000000u | a, v);
        }
        /* w2: QUIÉN escribe la base del InterruptMain (0x03007438) o los
         * punteros que el loader deja en el espejo BIOS (0x020000d0..0xec).
         * Permanente: interesa el PRIMER escritor, no el último. */
        if (gba_w2_i < GBA_W2_RING &&
            (a == 0x03007438u || a == 0x0300743cu || (a >= 0x020000d0u && a < 0x020000f0u) ||
             (a < 0x00000100u && v == 0x03003580u) ||
             (v == 0x02000200u || v == 0x020000d4u || v == 0x020001e8u))) {
            gba_w2_a[gba_w2_i] = a; gba_w2_v[gba_w2_i] = v;
            gba_w2_k[gba_w2_i] = gba_last_key; gba_w2_e[gba_w2_i] = R[15];
            gba_w2_i++;
        }
    }
}
void gba_dbg_trace(uint32_t pc, uint32_t cycles) {
    static char b[40];
    static const char* hdr = "trace:";
    int p = 0;
    for (const char* s = hdr; *s; ) b[p++] = *s++;
    b[p++] = ' ';
    for (int i = 28; i >= 0; i -= 4) b[p++] = "0123456789abcdef"[(pc >> i) & 0xF];
    b[p++] = ' ';
    for (int i = 28; i >= 0; i -= 4) b[p++] = "0123456789abcdef"[(cycles >> i) & 0xF];
    b[p++] = '\n'; b[p] = 0;
    long ret;
    __asm__ volatile("mov x0, %1\nmov x1, %2\nhlt #0xf000\nmov %0, x0"
        : "=r"(ret) : "r"((long)0x04), "r"((long)b) : "x0","x1","memory","cc");
}
/* volcar los primeros N bloques ejecutados para localizar un cuelgue
 * dentro de un único bloque/helper (el dispatcher no avanza más) */
uint32_t gba_trace_prev_key = 0;
void gba_boot_trace(uint32_t key, uint32_t n) {
    if (n >= 4000u) return;
    static char b[40];
    int p = 0;
    b[p++] = 'b'; b[p++] = 't'; b[p++] = ' ';
    for (int i = 28; i >= 0; i -= 4) b[p++] = "0123456789abcdef"[(key >> i) & 0xF];
    b[p++] = ' ';
    for (int i = 28; i >= 0; i -= 4) b[p++] = "0123456789abcdef"[(n >> i) & 0xF];
    b[p++] = '\n'; b[p] = 0;
    long ret;
    __asm__ volatile("mov x0, %1\nmov x1, %2\nhlt #0xf000\nmov %0, x0"
        : "=r"(ret) : "r"((long)0x04), "r"((long)b) : "x0","x1","memory","cc");
}
#else
/* (no-op: definido como macro vacía en gba_runtime.h para builds Android) */
#define gba_wr_ring(a,v) ((void)0)
#endif

/* Contadores del dispatcher (definidos en master.c). Se declaran aquí porque las
 * trazas de gba_hw_advance/gba_hw_vblank los usan, y esas funciones viven antes
 * de la sección donde el resto del runtime los referenciaba. */
extern uint32_t gba_blocks_run;
extern uint32_t gba_cycles;
uint32_t gba_reset_requested = 0u;      /* SoftReset: el dispatcher re-arranca y sigue */
extern uint32_t gba_running;            /* definido en master.c */

/* Memoria GBA mapeada completa (0x00000000..0x0FFFFFFF) */
uint8_t gba_mem[0x10000000];

static uint8_t* rom_ptr;
static uint32_t rom_size;

/* Framebuffer */
static uint16_t fb[GBA_W * GBA_H];

/* hooks de hardware (definidos más abajo) */
void gba_hw_write_hook(uint32_t a, uint32_t v, int size);
uint8_t  gba_hw_read_byte_hook(uint32_t a, uint8_t v);
uint16_t gba_hw_read_half_hook(uint32_t a, uint16_t v);
uint32_t gba_hw_read_word_hook(uint32_t a, uint32_t v);
static void io16(uint32_t a, uint16_t v);
/* Ciclos por frame GBA (definición única: también lo necesitan las trazas de
 * gba_hw_vblank, que viven antes de la sección de timers/VCOUNT). */
#define FRAME_CYCLES 280896u
static void render_bg_regular(int bg, uint16_t cnt, uint16_t hof, uint16_t vof);
static void render_bg_affine(int bg, uint16_t cnt, uint32_t pa, uint32_t pb,
                             uint32_t pc, uint32_t pd, uint32_t rx, uint32_t ry,
                             uint32_t orgx, uint32_t orgy);
static void render_obj(void);
static uint32_t oam_r16(uint32_t off);
void gba_check_irq(void);
static uint16_t fb_color[GBA_W * GBA_H];
static uint8_t  fb_prio[GBA_W * GBA_H];
static void put_px(int x, int y, uint16_t color, uint8_t prio);

/* estado de hardware (definido en la sección HARDWARE) */
#define AFIFO_SZ 0x4000
static uint32_t tim_count[4], tim_rem[4];
static uint8_t  tim_run[4];
static const uint32_t tim_presc[4] = {1, 64, 256, 1024};
static int8_t af_fifo[2][AFIFO_SZ];
static uint32_t af_head[2], af_tail[2];
static int16_t af_out[AFIFO_SZ * 2];
static uint32_t af_outhead, af_outtail;
static uint32_t af_rate = 18120;
static void af_consume(int ch);

/* ---- Acceso a memoria mapeado ----
 * La CPU recompilada llama estas funciones en lugar de acceder a
 * memoria cruda, porque el hardware GBA tiene memoria mapeada.
 * La ROM (0x08000000) se redirige al puntero real.
 */
uint8_t gba_rb(uint32_t a) {
    a &= 0x0FFFFFFF;
    if (a >= 0x08000000 && a < 0x0A000000) {
        uint32_t off = a - 0x08000000;
        return off < rom_size ? rom_ptr[off] : 0;
    }
    uint8_t v = gba_mem[a];
    return gba_hw_read_byte_hook(a, v);
}
uint16_t gba_rh(uint32_t a) {
    a &= 0x0FFFFFFE;
    uint16_t v;
    if (a >= 0x08000000 && a < 0x0A000000) {
        uint32_t off = a - 0x08000000;
        if (off + 1 < rom_size) v = (uint16_t)(rom_ptr[off] | (rom_ptr[off+1] << 8));
        else v = 0;
    } else {
        v = (uint16_t)(gba_mem[a] | (gba_mem[a+1] << 8));
    }
    return gba_hw_read_half_hook(a, v);
}
uint32_t gba_rw(uint32_t a) {
    a &= 0x0FFFFFFC;
    uint32_t v;
    if (a >= 0x08000000 && a < 0x0A000000) {
        uint32_t off = a - 0x08000000;
        if (off + 3 < rom_size) v = rom_ptr[off] | (rom_ptr[off+1]<<8) | (rom_ptr[off+2]<<16) | (rom_ptr[off+3]<<24);
        else v = 0;
    } else {
        v = (uint32_t)gba_mem[a] | ((uint32_t)gba_mem[a+1]<<8) | ((uint32_t)gba_mem[a+2]<<16) | ((uint32_t)gba_mem[a+3]<<24);
    }
    v = gba_hw_read_word_hook(a, v);
#if defined(GBA_NO_FILE) && defined(GBA_TRACE)
    {   /* anillo de lecturas de punteros/tablas (<0x04000000) con la clave del
         * bloque lector: los saltos salvajes nacen casi siempre aquí. */
        extern uint32_t gba_last_key;
        if (a < 0x04000000u || (a >= 0x02000000u && a < 0x02000300u)) {
            uint32_t s = gba_rd_i % 24u; gba_rd_i++;
            gba_rd_a[s] = a; gba_rd_v[s] = v; gba_rd_k[s] = gba_last_key;
        }
        /* base del InterruptMain (agbsdk) y sus lecturas de registro: el valor
         * 0x0611xxxx sale de una de estas cuatro, con base=0 o envuelta */
        if (a == 0x03007438u || a == 0x0300743cu ||
            (a < 0x00000100u && gba_last_key >= 0x08000248u && gba_last_key < 0x080003a0u)) {
            gba_bz_ring(a, v);
        }
    }
#endif
    return v;
}
void gba_wb(uint32_t a, uint8_t v) {
    a &= 0x0FFFFFFF;
    if (a >= 0x08000000) return;
    if (a == 0x04000202u || a == 0x04000203u) {      /* IF: W1C (GBATEK 04000202h) */
        uint32_t i = a - 0x04000202u;
        gba_mem[0x04000202u + i] &= (uint8_t)~v;
        return;
    }
    gba_mem[a] = v; gba_wr_ring(a, v); gba_hw_write_hook(a, v, 1);
}
/* IF (0x04000202) es write-1-to-clear: el juego confirma IRQs escribiendo los
 * bits ocurridos; los demás bits del registro se conservan. Escrito como semáforo
 * normal, el ack borraría los flags pendientes y IntrWait jamás regresaría. */
static inline int gba_if_w1c_half(uint32_t a, uint16_t v) {
    if (a != 0x04000202u) return 0;
    uint16_t old = (uint16_t)(gba_mem[0x04000202u] | (gba_mem[0x04000203u] << 8));
    uint16_t nw = (uint16_t)(old & ~v);
    gba_mem[0x04000202u] = (uint8_t)nw; gba_mem[0x04000203u] = (uint8_t)(nw >> 8);
    return 1;
}
void gba_wh(uint32_t a, uint16_t v) {
    a &= 0x0FFFFFFE;
    if (a < 0x08000000) {
        if (gba_if_w1c_half(a, v)) return;
        gba_mem[a] = v; gba_mem[a+1] = v>>8; gba_wr_ring(a, v); gba_hw_write_hook(a, v, 2);
    }
}
void gba_ww(uint32_t a, uint32_t v) {
    a &= 0x0FFFFFFC;
    if (a < 0x08000000) {
        /* palabra que cruza IF: p.ej. STR R0,[0x04000200] (IE bajo + IF alto) */
        if (a == 0x04000200u) { gba_wh(a, (uint16_t)v); gba_wh(a + 2u, (uint16_t)(v >> 16));
                                gba_hw_write_hook(a, v, 4); return; }
        if (gba_if_w1c_half(a, (uint16_t)v)) return;
        gba_mem[a]=v; gba_mem[a+1]=v>>8; gba_mem[a+2]=v>>16; gba_mem[a+3]=v>>24;
        gba_wr_ring(a, v);
        gba_hw_write_hook(a, v, 4);
    }
}

/* El código recompilado salta a una dirección; en recompilación estática
 * los bloques se enrutan por función. Por ahora, registramos el salto. */
void gba_goto(uint32_t addr) {
    /* En una recompilación completa, el dispatcher enruta al bloque
     * recompilado correspondiente. Aquí lo dejamos como marca. */
    R[15] = addr;
}

/* E/S de hardware */
void gba_io_write(uint32_t addr, uint32_t val, int size) {
    /* PPU registers etc. se mapean a gba_mem como IO */
    if (addr >= 0x04000000 && addr < 0x04000400) {
        if (size == 1) { gba_mem[addr] = val; gba_mem[addr+1] = val>>8; }
        else { gba_ww(addr, val); }
    }
}
uint32_t gba_io_read(uint32_t addr, int size) {
    if (addr >= 0x04000000 && addr < 0x04000400) {
        return size == 1 ? gba_rh(addr) : gba_rw(addr);
    }
    return 0;
}

/* ---- PPU: renderizado completo (Fase 3) ----
 * Modos: 0 (4 BG regulares), 1 (BG0/1 regular + BG2 affine), 2 (BG2/3 affine),
 * 3/4/5 (bitmaps), y sprites OAM. Ventanas y mosaicos: TODO documentado. */

#define VRAM_ADDR(a) (gba_mem[0x06000000u + (a)])
static uint32_t vram_r8(uint32_t off)  { return gba_mem[0x06000000u + off]; }
static uint32_t vram_r16(uint32_t off) { off &= ~1u; return gba_mem[0x06000000u + off] | (gba_mem[0x06000000u + off + 1] << 8); }
static uint32_t oam_r16(uint32_t off)  { off &= ~1u; return gba_mem[0x07000000u + off] | (gba_mem[0x07000000u + off + 1] << 8); }

static void put_px(int x, int y, uint16_t color, uint8_t prio) {
    if ((unsigned)x >= GBA_W || (unsigned)y >= GBA_H) return;
    int i = y * GBA_W + x;
    if (prio < fb_prio[i]) { fb_prio[i] = prio; fb_color[i] = color; }
}

/* BG regular (affine=0): teselas 4bpp/8bpp con scroll y flip */
static void render_bg_regular(int bg, uint16_t cnt, uint16_t hof, uint16_t vof) {
    int prio = cnt & 3;
    uint32_t chbase = 0x0000 + ((cnt >> 6) & 3) * 0x4000;
    uint32_t sbase  = ((cnt >> 8) & 0x1F) * 0x800;
    int size = (cnt >> 14) & 3;
    static const int bw[4] = {32, 64, 128, 128};
    static const int bh[4] = {32, 32, 32, 64};
    int w = bw[size], h = bh[size];
    for (int y = 0; y < GBA_H; y++) {
        int my = ((y + vof) % h + h) % h;
        for (int x = 0; x < GBA_W; x++) {
            int mx = ((x + hof) % w + w) % w;
            uint32_t se = vram_r16(sbase + (uint32_t)(my >> 3) * (uint32_t)w + (uint32_t)(mx >> 3) * 2);
            int palofs = (se >> 12) & 0xF;
            int tno = se & 0x3FF;
            if (se & 0x400) mx = 7 - mx;              /* flip X */
            if (se & 0x800) my = 7 - my;              /* flip Y */
            uint32_t toff = chbase + (uint32_t)tno * 32 + (uint32_t)(my & 7) * 4 + ((mx & 7) >> 1);
            uint8_t b = (uint8_t)vram_r8(toff);
            int px = (mx & 1) ? (b >> 4) : (b & 0xF);
            uint16_t col = (uint16_t)palofs * 16 + px;
            uint16_t color = (uint16_t)(gba_mem[0x05000000u + col*2] | (gba_mem[0x05000001u + col*2] << 8));
            put_px(x, y, color, (uint8_t)prio);
        }
    }
}

/* BG affine (affine=1 usa pa/pb/pc/pd y punto de referencia del BG) */
static void render_bg_affine(int bg, uint16_t cnt, uint32_t pa, uint32_t pb,
                             uint32_t pc, uint32_t pd, uint32_t rx, uint32_t ry,
                             uint32_t orgx, uint32_t orgy) {
    int prio = cnt & 3;
    uint32_t chbase = ((cnt >> 6) & 3) * 0x4000;
    uint32_t sbase  = ((cnt >> 8) & 0x1F) * 0x800;
    int sizebits = (cnt >> 14) & 3;
    int w = 128 << (sizebits & 3);
    static const int szmap[4] = {128, 256, 512, 1024};
    w = szmap[sizebits & 3];
    uint32_t refx = rx - 120, refy = ry - 80;    /* pantalla centrada en el punto de referencia */
    for (int y = 0; y < GBA_H; y++) {
        int32_t dy = y - (int32_t)refy;
        for (int x = 0; x < GBA_W; x++) {
            int32_t dx = x - (int32_t)refx;
            int32_t tx = (((int32_t)pa * dx + (int32_t)pb * dy) >> 8) + (int32_t)orgx;
            int32_t ty = (((int32_t)pc * dx + (int32_t)pd * dy) >> 8) + (int32_t)orgy;
            if (tx < 0 || ty < 0 || tx >= w || ty >= w) continue;   /* transparent outside */
            uint32_t tno = vram_r8(sbase + (uint32_t)(ty >> 3) * (uint32_t)(w >> 3) + (uint32_t)(tx >> 3));
            uint8_t b = (uint8_t)vram_r8(chbase + (uint32_t)tno * 32 + (uint32_t)(ty & 7) * 4 + ((tx & 7) >> 1));
            int px = (tx & 1) ? (b >> 4) : (b & 0xF);
            uint32_t col = (uint32_t)px * 2;   /* affine usa paleta 0 */
            uint16_t color = (uint16_t)(gba_mem[0x05000000u + col] | (gba_mem[0x05000001u + col] << 8));
            put_px(x, y, color, (uint8_t)prio);
        }
    }
}

/* sprites: recorre OBJ 127→0; BG gana empates de prioridad.
 * Direccionamiento de teselas 1D: columnas de 8 teselas, bloques apilados.
 * TODO VERIF DISPOSITIVO: confirmar 1D/2D exactos contra gbatek/tonc. */
static void render_obj(void) {
    for (int i = 127; i >= 0; i--) {
        uint32_t a0 = oam_r16(i * 8 + 0);
        uint32_t a1 = oam_r16(i * 8 + 2);
        uint32_t a2 = oam_r16(i * 8 + 4);
        if ((a0 >> 8) & 1) continue;                       /* desactivado */
        int shape = (a0 >> 14) & 3, size = (a1 >> 12) & 7;
        static const int ow[4][8] = { {8,16,32,64,0,0,0,128}, {8,16,32,32,0,0,128,0},
                                      {8,16,16,8,0,0,0,0},    {8,16,32,32,0,128,0,0} };
        static const int oh[4][8] = { {8,8,8,8,32,64,0,0},   {8,16,16,32,32,64,0,0},
                                      {8,16,32,16,0,0,0,0},  {8,16,32,32,64,0,0,0} };
        int w = ow[shape][size & 7], h = oh[shape][size & 7];
        if (w == 0 || h == 0) continue;
        int prio = (a2 >> 10) & 3;
        int rot = (a2 >> 8) & 1;
        int dbl = ((a0 >> 5) & 1) && rot;
        int bpp16 = ((a1 >> 12) & 3) == 3;
        int map2d = (a0 >> 6) & 1;
        int base = a1 & 0x3FF;
        int x = (int)(a0 & 0x1FFu); if (x >= 256) x -= 512;
        int y = (int)(a1 & 0xFFu);  if (y >= 160) y -= 256;
        int ew = dbl ? w * 2 : w, eh = dbl ? h * 2 : h;
        int rofs = (int)((a2 & 0x1F) * 16);
        int32_t pa = 0, pb = 0, pc = 0, pd = 0;
        if (rot) {
            pa = (int16_t)oam_r16(0x3F8 + rofs + 0); pb = (int16_t)oam_r16(0x3F8 + rofs + 4);
            pc = (int16_t)oam_r16(0x3F8 + rofs + 2); pd = (int16_t)oam_r16(0x3F8 + rofs + 6);
        }
        for (int py = 0; py < eh; py++) {
            int scry = y + py;
            if (scry < 0 || scry >= GBA_H) continue;
            for (int px = 0; px < ew; px++) {
                int scrx = x + px;
                if (scrx < 0 || scrx >= GBA_W) continue;
                int tx, ty;
                if (rot) {
                    int32_t cx = px - (dbl ? w : w / 2), cy = py - (dbl ? h : h / 2);
                    tx = ((pa * cx + pb * cy) >> 8) + w / 2;
                    ty = ((pc * cx + pd * cy) >> 8) + h / 2;
                    if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
                } else {
                    tx = px; ty = py;
                }
                int sx = tx >> 3, sy = ty >> 3, tw = w >> 3;
                int t;
                if (map2d) t = base + sy * tw + sx;
                else t = base + sx * 8 + (sy & 7) + (sy >> 3) * (tw * 8);
                if (bpp16) t &= ~1;   /* 16bpp: índices pares */
                uint32_t toff;
                if (bpp16) toff = 0x10000u + (uint32_t)t * 32u + (uint32_t)(ty & 7) * 8u + (uint32_t)(tx & 7) * 2u;
                else       toff = 0x10000u + (uint32_t)t * 32u + (uint32_t)(ty & 7) * 4u + ((tx & 7) >> 1);
                uint16_t color;
                if (bpp16) {
                    color = (uint16_t)(gba_mem[0x06000000u + toff] | (gba_mem[0x06000000u + toff + 1] << 8));
                } else {
                    uint8_t b = gba_mem[0x06000000u + toff];
                    int palofs = (a2 >> 12) & 0xF;
                    int pi = (tx & 1) ? (b >> 4) : (b & 0xF);
                    if (pi == 0) continue;             /* transparente */
                    uint32_t col = (uint32_t)palofs * 16 + pi;
                    color = (uint16_t)(gba_mem[0x05000000u + col*2] | (gba_mem[0x05000001u + col*2] << 8));
                }
                put_px(scrx, scry, color, (uint8_t)prio);
            }
        }
    }
}

/* ---- PPU: renderiza el framebuffer desde la VRAM/OAM/paleta en gba_mem ---- */
void gba_render(void) {
    uint16_t dispcnt = gba_mem[0x04000000] | (gba_mem[0x04000001] << 8);
    int mode = dispcnt & 7;
    uint16_t backdrop = (uint16_t)(gba_mem[0x05000000] | (gba_mem[0x05000001] << 8));
    for (int i = 0; i < GBA_W * GBA_H; i++) { fb_color[i] = backdrop; fb_prio[i] = 4; }

    if (mode == 3) {                                   /* bitmap 16bpp */
        for (int i = 0; i < GBA_W*GBA_H; i++) fb[i] = gba_mem[0x06000000 + i*2] | (gba_mem[0x06000001 + i*2] << 8);
        return;
    } else if (mode == 4) {                            /* 256 colores, páginas */
        int page = (dispcnt >> 4) & 1;
        uint32_t base = 0x06000000u + (uint32_t)page * 0xA000u;
        for (int i = 0; i < GBA_W*GBA_H; i++) {
            uint8_t idx = gba_mem[base + i];
            fb[i] = (uint16_t)(gba_mem[0x05000000u + idx*2] | (gba_mem[0x05000001u + idx*2] << 8));
        }
        return;
    } else if (mode == 5) {                            /* 128x256x8bpp (visible recortado) */
        int page = (dispcnt >> 4) & 1;
        uint32_t base = 0x06000000u + (uint32_t)page * 0xA000u;
        for (int y = 0; y < GBA_H; y++)
            for (int x = 0; x < GBA_W; x++) {
                uint8_t idx = gba_mem[base + y * 128 + x];
                fb[y*GBA_W + x] = (uint16_t)(gba_mem[0x05000000u + idx*2] | (gba_mem[0x05000001u + idx*2] << 8));
            }
        return;
    }

    /* modos tile 0/1/2: BG en orden 0→3 con prioridad estricta '<'
     * (empates: gana el BG de índice más bajo; OBJ con igual número que
     * un BG queda detrás del BG; entre OBJ, gana el de índice más alto) */
    for (int bg = 0; bg <= 3; bg++) {
        if (!(dispcnt & (1u << (8 + bg)))) continue;
        uint16_t cnt = (uint16_t)(gba_mem[0x04000008 + bg*2] | (gba_mem[0x04000009 + bg*2] << 8));
        int affine = (mode == 1 && bg >= 2) || (mode == 2);
        uint32_t hof = gba_mem[0x04000018 + bg*4] | (gba_mem[0x04000019 + bg*4] << 8);
        uint32_t vof = gba_mem[0x0400001A + bg*4] | (gba_mem[0x0400001B + bg*4] << 8);
        if (!affine) {
            render_bg_regular(bg, cnt, (uint16_t)hof, (uint16_t)vof);
        } else {
            uint32_t pb_ = 0x04000020 + (uint32_t)bg * 0x10u;
            uint32_t pa = (uint16_t)(gba_mem[pb_+0] | (gba_mem[pb_+1]<<8));
            uint32_t pb = (uint16_t)(gba_mem[pb_+2] | (gba_mem[pb_+3]<<8));
            uint32_t pc = (uint16_t)(gba_mem[pb_+4] | (gba_mem[pb_+5]<<8));
            uint32_t pd = (uint16_t)(gba_mem[pb_+6] | (gba_mem[pb_+7]<<8));
            uint32_t refx = (uint32_t)(gba_mem[pb_+8] | (gba_mem[pb_+9]<<8) | ((uint32_t)(gba_mem[pb_+10] | (gba_mem[pb_+11]<<8)) << 16));
            uint32_t refy = (uint32_t)(gba_mem[pb_+12] | (gba_mem[pb_+13]<<8) | ((uint32_t)(gba_mem[pb_+14] | (gba_mem[pb_+15]<<8)) << 16));
            /* org = signo-extend 28 bits; aquí 20.8 ≈ >>8 como desplazado interno */
            render_bg_affine(bg, cnt, pa, pb, pc, pd, refx >> 8, refy >> 8, refx >> 8, refy >> 8);
        }
    }

    if (dispcnt & (1u << 12))                          /* OBJ */
        render_obj();

    for (int i = 0; i < GBA_W * GBA_H; i++) fb[i] = fb_color[i];
}

/* Inicialización */
void gba_runtime_init(uint8_t* rom, uint32_t size) {
    rom_ptr = rom; rom_size = size;
    memset(gba_mem, 0, sizeof(gba_mem));
    /* KEYINPUT es active-low y de lectura: su reset-value es 0x03FF (ningún
     * botón). Con gba_mem a 0 el ROM veía «todos pulsados» para siempre (visto
     * en el spin de arranque de FireRed). RCNT (0x04000134) a modo GP. */
    io16(0x04000130, 0x03FFu);
    io16(0x04000134, 0x8000u);
    /* Poner la ROM en el espacio mapeado (copia no hace falta, se redirige) */
}

void gba_runtime_frame(void) {
    gba_render();
    gba_save_flush();
}

uint16_t* gba_get_fb_ptr(void) {
    return fb;
}

/* ---- DMA ---- */
static void gba_dma_run(int ch) {
    uint32_t base = 0x040000B0 + (uint32_t)ch * 0xC;
    uint32_t s = gba_mem[base] | (gba_mem[base+1]<<8) | (gba_mem[base+2]<<16) | ((uint32_t)gba_mem[base+3]<<24);
    uint32_t d = gba_mem[base+4] | (gba_mem[base+5]<<8) | (gba_mem[base+6]<<16) | ((uint32_t)gba_mem[base+7]<<24);
    uint32_t cnt = gba_mem[base+8] | (gba_mem[base+9]<<8);
    uint16_t ctl = gba_mem[base+0xA] | (gba_mem[base+0xB] << 8);
    if (ch == 0) cnt &= 0xFFFFu;             /* DMA0: 16 bits */
    else cnt &= 0xFFFFFu;
    if (cnt == 0) cnt = (ch == 0) ? 0x10000u : 0x100000u;
#if defined(GBA_TRACE) && defined(GBA_NO_FILE)
    /* Trazar toda transferencia DMA0/1/2 (no la de sonido, que se repite cada
     * frame). Dos emisiones: un solo par de hex no cabe canal+cuenta+fuente+
     * destino sin perder bits (hacer `d << 1` corrió el bit 24 y fabricó una
     * etiqueta 0x2B que el parser tomó por otra cosa). 0x2C = canal|cuenta con
     * fuente al lado; 0x2D = fuente|destino. Solo interesan los destinos que no
     * son ROM: ahí es donde caería código reubicado. */
    if (ch < 3 && d < 0x08000000u) {
        gba_dbg_trace(0x2C000000u | ((uint32_t)ch << 20) | (cnt & 0xFFFFFu),
                      (s >= 0x08000000u ? s - 0x08000000u : s));
        gba_dbg_trace(0x2D000000u | (s & 0xFFFFFu), d & 0x0FFFFFFFu);
    }
#endif
#if defined(GBA_TRACE) && defined(GBA_NO_FILE)
    /* Rastreo de la ZONA de destino, no solo el primer word: IntrMain copia a
     * 0x03003540..0x03003580 y solo veíamos 0x03003580 porque el registro iba
     * por PC y se saturaba con los primeros escritorios. */
    if (d >= 0x03003000u && d < 0x03004000u) {
        static int zn = 0;
        uint32_t step = (ctl >> 10) & 1 ? 4u : 2u;
        for (uint32_t i = 0; i < cnt && zn < 400; i += 16, zn++)
            gba_dbg_trace(0x2E000000u | ((d + i * step) & 0x00FFFFFFu),
                          (s >= 0x08000000u ? s - 0x08000000u + i * step : s));
    }
#endif
    int size32 = (ctl >> 10) & 1;
    int dst_mode = (ctl >> 8) & 3, src_mode = (ctl >> 6) & 3;
    int irq_en = (ctl >> 12) & 1;
    uint32_t sa = s, da = d;
    uint32_t word = size32 ? 4 : 2;
    for (uint32_t i = 0; i < cnt; i++) {
        if (size32) { uint32_t v = gba_rw(sa); gba_ww(da, v); }
        else        { uint32_t v = gba_rh(sa); gba_wh(da, (uint16_t)v); }
        if (src_mode == 0) sa += word;
        else if (src_mode == 1) sa -= word;
        else if (src_mode == 3) { if (i + 1 == cnt) sa = s; else sa += word; }
        if (dst_mode == 0) da += word;
        else if (dst_mode == 1) da -= word;
        else if (dst_mode == 3) { if (i + 1 == cnt) da = d; }
    }
    /* desactivar canal (una transferencia si no repeat) */
    if (!((ctl >> 3) & 1)) io16(base + 0xA, (uint16_t)(ctl & ~0x8000u));
    else { /* repeat: re-carga count/addr desde sombras */ io16(base+0xA, ctl); }
    if (irq_en) gba_raise_irq(8u + (uint32_t)ch);
}

/* ---- timers ---- */
static void timer_overflow(int i) {
    gba_raise_irq(4u + (uint32_t)i);
    /* GBATEK: TM0CNT_L=04000100h (no 04000000h — eso es DISPCNT) */
    tim_count[i] = (uint16_t)(gba_mem[0x04000100u + i*4] | (gba_mem[0x04000101u + i*4] << 8));
    /* encadenamiento: TM(i+1) incrementa en 1 si corre */
    if (i < 3 && tim_run[i+1]) {
        tim_count[i+1]++;
        if ((tim_count[i+1] & 0xFFFFu) == 0) timer_overflow(i + 1);
    }
    /* DMA con startsel=timer */
    for (int ch = 0; ch < 4; ch++) {
        uint32_t base = 0x040000B0 + (uint32_t)ch * 0xC;
        uint16_t ctl = gba_mem[base+0xA] | (gba_mem[base+0xB] << 8);
        int start = (ctl >> 4) & 3;
        if ((ctl & 0x8000u) && start == 3) {
            int tsel = (ch >= 2) ? 1 : 0;
            if (tsel == i) gba_dma_run(ch);
        }
    }
    /* audio: FIFO A ← timer0, FIFO B ← timer1 */
    if (i == 0) af_consume(0);
    if (i == 1) af_consume(1);
}

/* ---- Hooks del dispatcher ----
 * gba_hw_advance: timers con los ciclos consumidos por el bloque ejecutado,
 * más detección de IRQ pendiente. gba_hw_vblank: frontera de frame. */
void gba_hw_advance(uint32_t cycles) {
#if defined(GBA_TRACE) && defined(GBA_NO_FILE)
    if (gba_blocks_run < 6u) gba_dbg_trace(0x4E000000u | ((R[15] >> 8) & 0x00FFFFFFu), R[15]);
#endif
    for (int i = 0; i < 4; i++) {
        if (!tim_run[i]) continue;
        uint32_t div = tim_presc[(gba_mem[0x04000103u + i*4] >> 2) & 3];
        tim_rem[i] += cycles;
        while (tim_rem[i] >= div) {
            tim_rem[i] -= div;
            tim_count[i]++;
            if ((tim_count[i] & 0xFFFFu) == 0) timer_overflow(i);
        }
    }
    gba_check_irq();
}

void gba_hw_vblank(void) {
#if defined(GBA_TRACE) && defined(GBA_NO_FILE)
    /* DISPCNT (tag 0x18) y DISPSTAT|VCOUNT|IF (tag 0x19) en cada frontera: dice
     * si el juego llegó a habilitar pantalla y si las IRQ que espera se firman. */
    { extern uint32_t gba_cycles;
      static uint32_t vb_n = 0;
      if (vb_n < 40u) { vb_n++;
        gba_dbg_trace(0x18000000u | (gba_rh(0x04000000) & 0xFFFFu), R[15]);
        gba_dbg_trace(0x19000000u | (gba_rh(0x04000004) & 0xFFFFu),
                      ((gba_cycles * 228u) / FRAME_CYCLES) | ((gba_rh(0x04000202) & 0xFFFFu) << 16)); } }
#endif
    uint16_t dstat = gba_mem[0x04000004] | (gba_mem[0x04000005] << 8);
    dstat |= 1u;
    io16(0x04000004, dstat);
    /* IF bit0 se firma en CADA vblank (hardware); la petición de IRQ la
     * decide check_irq según IE/IME. DISPSTAT&8 solo controla si el juego
     * quiere IRQ de vblank, no si se marca el flag IF. */
    gba_raise_irq(0);
    /* DMA start=vblank */
    for (int ch = 0; ch < 4; ch++) {
        uint32_t base = 0x040000B0 + (uint32_t)ch * 0xC;
        uint16_t ctl = gba_mem[base+0xA] | (gba_mem[base+0xB] << 8);
        if ((ctl & 0x8000u) && ((ctl >> 4) & 3) == 1) gba_dma_run(ch);
    }
    gba_check_irq();
}

/* ==========================================================================
 * HARDWARE: timers, DMA, audio FIFO, save. hooks de E/S para los accessores.
 * (estado de timers/audio declarado arriba)
 * ========================================================================== */

static void af_consume(int ch) {
    if (af_head[ch] != af_tail[ch]) {
        int8_t s = af_fifo[ch][af_tail[ch] & (AFIFO_SZ - 1)];
        af_tail[ch]++;
        int32_t mix = (int32_t)s << 4;
        if (af_outhead - af_outtail < AFIFO_SZ * 2) {
            af_out[af_outhead & (AFIFO_SZ * 2 - 1)] = (int16_t)mix;
            af_outhead++;
        }
    } else {
        if (af_outhead - af_outtail < AFIFO_SZ * 2) {
            af_out[af_outhead & (AFIFO_SZ * 2 - 1)] = 0;
            af_outhead++;
        }
    }
}

/* ---- save: SRAM / Flash 128K / EEPROM ---- */
#define SAVE_SZ 0x20000
static uint8_t save_mem[SAVE_SZ];
static int save_type = -1;         /* -1 auto, 0 SRAM, 1 Flash, 2/3 EEPROM 8/16K */
static int save_dirty = 0;
/* flash state */
static int fl_st = 0; static uint32_t fl_cmd = 0; static int fl_id_phase = 0;
/* eeprom state */
static uint32_t ee_in = 0; static int ee_nbits = 0; static uint32_t ee_out = 0; static int ee_outbits = 0;
static char save_path[512] = {0};

void gba_set_save_path(const char* path) {
#ifdef GBA_NO_FILE
    (void)path;
#else
    snprintf(save_path, sizeof(save_path), "%s", path);
    FILE* f = fopen(save_path, "rb");
    if (f) { fread(save_mem, 1, SAVE_SZ, f); fclose(f); }
#endif
}

/* audio: drenar muestras int16 (mono) hacia Java */
int gba_audio_drain(uint8_t* dst, int maxbytes) {
    int n = 0;
    while (n + 2 <= maxbytes && af_outhead != af_outtail) {
        int16_t s = af_out[af_outtail & (AFIFO_SZ * 2 - 1)];
        af_outtail++;
        dst[n++] = (uint8_t)(s & 0xFF);
        dst[n++] = (uint8_t)((s >> 8) & 0xFF);
    }
    return n;
}
uint32_t gba_audio_rate(void) { return af_rate; }

/* persistencia de save: volcar si hay cambios */
void gba_save_flush(void) {
#ifdef GBA_NO_FILE
    return;
#else
    if (!save_dirty || !save_path[0]) return;
    FILE* f = fopen(save_path, "wb");
    if (f) { fwrite(save_mem, 1, SAVE_SZ, f); fclose(f); }
    save_dirty = 0;
#endif
}

/* raw IO writes (sin hooks) */
static void io16(uint32_t a, uint16_t v) { a &= 0x0FFFFFFE; gba_mem[a] = (uint8_t)v; gba_mem[a+1] = (uint8_t)(v>>8); }

/* VCOUNT derivado del ciclo que acumula el dispatcher dentro del frame */
extern uint32_t gba_cycles;
static uint32_t gba_vcount(void) { return (gba_cycles * 228u) / FRAME_CYCLES; }

static void gba_dma_run(int ch);
static void timer_overflow(int i);

/* --- write hook --- */
void gba_hw_write_hook(uint32_t a, uint32_t v, int size) {
#if defined(GBA_TRACE) && defined(GBA_NO_FILE)
    /* Observador de autocaída de código: los ROM comerciales se copian rutinas
     * a IWRAM en tiempo de ejecución (IntrMain y compañía). Esas escrituras son
     * la única pista de qué región del ROM ejecuta luego en qué dirección de
     * IWRAM, información que el BFS estático no puede reconstruir sin conocer
     * el formato (privado) de la tabla de copias de cada juego.
     * Se limita a la zona de código (excluye el tope de pila en 0x03007Fxx, que
     * es lo primero que se escribe y saturaba la cuota de trazas). */
    if (a >= 0x03000000u && a < 0x03007D00u) {
        static int iw_seen = 0;
        if (iw_seen < 512) { iw_seen++; gba_dbg_trace(0x2A000000u | (a & 0x00FFFFFFu), R[15]); }
    }
#endif
    if (a >= 0x04000000 && a < 0x04000400) {
        /* TMxCNT_H: 0x04000102 + i*4 (GBATEK; antes estaba en 0x04000002, que es
         * el Green-Swap indocumentado — los timers nunca arrancaban) */
        if (size == 2 && a >= 0x04000102u && a <= 0x0400010Eu && ((a - 0x04000102u) & 3) == 0) {
            int i = (int)((a - 0x04000102u) >> 2);
            if (v & 0x80u) {
                if (!tim_run[i]) {
                    tim_run[i] = 1;
                    uint32_t lval = gba_mem[0x04000100u + i*4] | (gba_mem[0x04000101u + i*4] << 8);
                    tim_count[i] = lval;
                    tim_rem[i] = 0;
                    if (i == 0 || i == 1) {
                        uint32_t div = tim_presc[(v >> 2) & 3];
                        uint32_t per = (0x10000u - lval) * div;
                        if (per > 0) af_rate = 16777216u / per;   /* Hz del FIFO */
                    }
                }
            } else tim_run[i] = 0;
        }
        /* DMAxCNT_H: enable → inmediato. DMA3CNT_H=040000DEh; el tope viejo
         * (0xF2) fabricaba canales 4/5 fuera de la tabla de DMA. */
        if (size == 2 && a >= 0x040000BA && a <= 0x040000DE && (((a - 0x040000BA) % 0xC) == 0)) {
            int ch = (int)((a - 0x040000BA) / 0xC);
            if (v & 0x8000u) {
                uint32_t start = (v >> 4) & 3;
                if (start == 0) gba_dma_run(ch);
            }
        }
        /* FIFOs Direct Sound: bytes en 0xA0-0xA3 (A) / 0xA4-0xA7 (B) */
        if (size == 1 && a >= 0x040000A0 && a < 0x040000A8) {
            int ch = (a >= 0x040000A4);
            if (af_head[ch] - af_tail[ch] < AFIFO_SZ) {
                af_fifo[ch][af_head[ch] & (AFIFO_SZ-1)] = (int8_t)v;
                af_head[ch]++;
            }
        } else if (size == 4 && (a == 0x040000A0 || a == 0x040000A4)) {
            int c = (a == 0x040000A4);
            for (int k = 0; k < 4; k++) {
                if (af_head[c] - af_tail[c] < AFIFO_SZ) {
                    af_fifo[c][af_head[c] & (AFIFO_SZ-1)] = (int8_t)(v >> (8*k));
                    af_head[c]++;
                }
            }
        }
        /* SOUNDCNT XL: bits de reset FIFO (11/15) */
        if (size == 4 && a == 0x04000082) {
            if (v & (1u<<11)) { af_head[0] = af_tail[0]; }
            if (v & (1u<<15)) { af_head[1] = af_tail[1]; }
        }
    }
    if (a >= 0x0E000000 && a < 0x0E010000) {
        if (size == 2) {
            uint16_t h = (uint16_t)v;
            if (save_type != 0) {
                /* protocolo flash */
                if (fl_st == 0 && a == 0x0E004000 && h == 0xAA) fl_st = 1;
                else if (fl_st == 1 && a == 0x0E002000 && h == 0x55) fl_st = 2;
                else if (fl_st == 2) {
                    fl_cmd = h & 0xFF;
                    fl_st = 3;
                    if (fl_cmd == 0xA0) { /* espera 2 bytes en dir */ }
                    else if (fl_cmd == 0x80 || fl_cmd == 0x10 || fl_cmd == 0x70 || fl_cmd == 0x81 || fl_cmd == 0x90 || fl_cmd == 0xB0 || fl_cmd == 0xC1 || fl_cmd == 0xD2 || fl_cmd == 0xDA || fl_cmd == 0xFF) fl_st = 0;
                    fl_id_phase = (fl_cmd == 0x90) ? 0 : 0;
                    if (fl_cmd == 0x90) { save_type = 1; fl_st = 0; }
                    if (fl_cmd == 0xFF) { save_type = 1; fl_st = 0; }
                    if (fl_cmd >= 0xB0 && fl_cmd <= 0xBB) { save_type = 1; fl_st = 0; }
                    if (fl_cmd == 0xD2 || fl_cmd == 0xE1) { save_type = 1; fl_st = 0; }
                } else if (fl_st == 3) {
                    /* programa byte (halfword-write → lower byte) */
                    if (a >= 0x0E000000 && a < 0x0E010000) {
                        save_mem[(a - 0x0E000000) % SAVE_SZ] = (uint8_t)(h & 0xFF);
                        save_dirty = 1; save_type = 1;
                    }
                    fl_st = 0;
                }
            } else {
                /* SRAM: escritura directa */
                uint32_t off = (a - 0x0E000000);
                if (off < SAVE_SZ) { save_mem[off] = (uint8_t)h; save_mem[off+1] = (uint8_t)(h>>8); save_dirty = 1; }
            }
        } else if (size == 1) {
            uint32_t off = (a - 0x0E000000);
            if (off < SAVE_SZ) { save_mem[off] = (uint8_t)v; save_dirty = 1; }
            if (save_type == -1) save_type = 0;   /* primera escritura simple = SRAM */
        }
    }
}

/* --- read hooks: timers vivos / save --- */
uint16_t gba_hw_read_half_hook(uint32_t a, uint16_t v) {
    if (a >= 0x04000000 && a < 0x04000400) {
        /* TMxCNT_L (0x04000100 + i*4): devuelve el contador vivo si corre */
        if (a >= 0x04000100u && a <= 0x0400010Cu && ((a & 3) == 0)) {
            int i = (int)((a - 0x04000100u) >> 2);   /* con el base 0x100, i=(a>>2)&3 daba 0 para TODO */
            if (tim_run[i]) return (uint16_t)tim_count[i];
        }
        /* VCOUNT: derivado del ciclo acumulado por el dispatcher */
        if (a == 0x04000006) return (uint16_t)gba_vcount();
        /* DISPSTAT: bit0 vive en memoria; bit2 vcount-flag aproximada */
        if (a == 0x04000004) {
            uint16_t d = v;
            if ((d >> 10) & 1u) {
                uint32_t cmp = (d >> 8) & 0xFFu;
                if (gba_vcount() == cmp) d |= 4u;
            }
            return d;
        }
    }
    if (a >= 0x0E000000 && a < 0x0E010000 && save_type == 1) {
        if (fl_cmd == 0x90) {                       /* lectura de ID */
            static const uint8_t ids[8] = {0xFF,0x1F,0xFF,0xD4,0xFF,0x1F,0xFF,0xD4};
            int idx = (int)(a - 0x0E000000) & 7;
            return ids[idx];
        }
        if (fl_cmd == 0xFF) return 0xFFFF;          /* reset: modo normal */
        return save_mem[(a - 0x0E000000) % SAVE_SZ]; /* datos flash */
    }
    if (a >= 0x0E000000 && a < 0x0E010000 && save_type == -1) {
        /* EEPROM detect: lectura alternada de 0x08000000/0x0E000000 */
        /* primer acceso a 0x0E000000 con patrón → eeprom */
    }
    return v;
}

uint8_t gba_hw_read_byte_hook(uint32_t a, uint8_t v) {
    if (a == 0x04000006u || a == 0x04000007u) return (uint8_t)gba_vcount();
    /* Bug (42): FireRed hace LDRB del byte bajo de TM0CNT_L esperando que el
     * contador VIVA (delay por timer). Sin esto el byte devolvía el valor de
     * recarga estático y el lazo `while((TM0CNT_L&0xFF)!=0x9F)` era eterno. */
    if ((a >> 24) <= 0x0Eu && a >= 0x04000100u && a <= 0x0400010Fu) {
        int i = (int)((a - 0x04000100u) >> 2);
        if (!(a & 2) && tim_run[i])                       /* bytes de CNT_L: contador vivo */
            return (uint8_t)(((uint16_t)tim_count[i]) >> ((a & 1) << 3));
        return (uint8_t)gba_mem[a];                       /* CNT_H: registro de control crudo */
    }
    if (a >= 0x0E000000 && a < 0x0E010000) {
        if (save_type == 1 && fl_cmd == 0xFF) return 0xFF;
        if (save_type == 1) return save_mem[(a - 0x0E000000) % SAVE_SZ];
        return save_mem[a - 0x0E000000];             /* SRAM plano */
    }
    return v;
}

uint32_t gba_hw_read_word_hook(uint32_t a, uint32_t v) {
    /* TODO F5: protocolo EEPROM (SPI emulado por patrones de lectura en
     * 0x08000000/0x0E000000). FireRed usa Flash 128K (implementado); EEPROM
     * queda pendiente — requiere verificación en dispositivo. */
    if ((a >> 24) <= 0x0Eu && a >= 0x04000100u && a <= 0x04000108u && ((a & 3) == 0)) {
        /* Bug (47): sin la guarda de región, 0x03007FFC (INTRT, alias 0x0C)
         * caía dentro del rango de timers y el hook devolvía el contador vivo
         * en vez del puntero a IntrMain — el diagnóstico de arranque mostraba
         * un falso "salto pending a 0x0611xxxx" cada frame. */
        int i = (int)((a - 0x04000100u) >> 2);
        if (tim_run[i]) {
            uint16_t live = (uint16_t)tim_count[i];
            uint16_t cnt  = (uint16_t)(gba_mem[a + 2] | (gba_mem[a + 3] << 8));
            return (uint32_t)live | ((uint32_t)cnt << 16);
        }
    }
    (void)v;
    return v;
}

#define SLOT_USR 0   /* USR y SYS comparten el banco "vivo" de R[] */
#define SLOT_FIQ 1
#define SLOT_IRQ 2
#define SLOT_SVC 3
#define SLOT_ABT 4
#define SLOT_UND 5

static uint32_t bank_r13[6], bank_r14[6], bank_spsr[6];
static uint32_t bank_fiq_hi[5];     /* R8-R12 en FIQ */

static int gba_mode_slot(uint32_t cpsr) {
    switch (cpsr & 0x1Fu) {
        case 0x11: return SLOT_FIQ;
        case 0x12: return SLOT_IRQ;
        case 0x13: return SLOT_SVC;
        case 0x17: return SLOT_ABT;
        case 0x1B: return SLOT_UND;
        default:   return SLOT_USR;
    }
}

static void gba_banks_save(void) {
    int s = gba_mode_slot(CPSR);
    if (s == SLOT_FIQ) for (int i = 0; i < 5; i++) bank_fiq_hi[i] = R[8 + i];
    bank_r13[s] = R[13];
    bank_r14[s] = R[14];
}

static void gba_banks_load(int s) {
    if (s == SLOT_FIQ) for (int i = 0; i < 5; i++) R[8 + i] = bank_fiq_hi[i];
    R[13] = bank_r13[s];
    R[14] = bank_r14[s];
}

/* Convención BIOS para SWI. El BIOS salva CPSR→SPSR_svc, pone R14_svc = instr+4
 * (instr+2 en Thumb) y ejecuta el servicio en SVC. Algunos servicios delegan en
 * IntrMain (el juego hace `BX` a 0x03003580 explícitamente, no por este camino)
 * y todos terminan saltando al vector 0x18, donde el BIOS restaura CPSR y PC.
 * El patrón comercial es `SWI nn; BX LR`: el vector 0x18 devuelve AL `BX LR`
 * del envoltorio, que se ejecuta con el R14 del JUEGO (el link del BL que llamó
 * al envoltorio). NO se pisa R[14] vivo — con eso se saltaba al propio BX LR
 * medido (clave 0x081e3bf2 inexistente). R14_svc se guarda en su banco para el
 * camino del vector (bloque que acaba en SWI → clave GBA_BIOS_RETURN_KEY). */
void gba_swi_enter(uint32_t num, uint32_t addr) {
    /* Bug (48): el bit0 de R14_svc es el MODO del retorno (1=Thumb). Enmascararlo
     * con ~1u hacía que el `BX LR` del envoltorio volviera en ARM a la mitad de
     * la instrucción siguiente: el lifter levantaba dato como código ARM (los
     * bytes Thumb de 0x080003b0 decodificados como ARM dan palabras tipo
     * 0xe59f0048, que un STR de pool guarda tal cual en IWRAM) y los retornos
     * caían en claves inexistentes. */
    uint32_t ret = (addr + ((CPSR & CPSR_T) ? 3u : 4u)) & ~0x0u;
    uint32_t live = CPSR;
    gba_banks_save();
    CPSR = (CPSR & ~0x1Fu) | 0x13u;      /* SVC, sin enmascarar I: el BIOS no lo hace */
    bank_spsr[SLOT_SVC] = live;
    bank_r14[SLOT_SVC] = ret;
}

/* Clave de dispatcher para el retorno del BIOS (vector 0x18). Debe coincidir
 * con GBA_BIOS_RETURN_KEY en gba_runtime.h. */
#define GBA_BIOS_RET_KEY 0x00000019u
void gba_bios_swi_return(void) {
    uint32_t new_cpsr = bank_spsr[SLOT_SVC];
    gba_banks_save();
    CPSR = new_cpsr;
    gba_banks_load(gba_mode_slot(new_cpsr));
    R[15] = bank_r14[SLOT_SVC] & ~1u;
    /* (el bit0 de R14_svc se conserva en el banco: quien devuelve al juego es el
     * `BX LR` del envoltorio, y ese sí respeta el bit de modo) */
}

void gba_cpu_switch_mode(uint32_t newmode) {
    gba_banks_save();
    CPSR = (CPSR & ~0x1Fu) | (newmode & 0x1Fu);
    gba_banks_load(gba_mode_slot(CPSR));
}

/* Inicializa bancos coherentes con el arranque del BIOS (GBATEK):
 * SP SYS=0x03007F00, SP IRQ=0x03007FA0, SP SVC=0x03007FE0; LR/SPSR de excepciones
 * a 0 (el modo de arranque del código recompilado es SVC 0x13). */
void gba_cpu_banks_init(void) {
    for (int s = 0; s < 6; s++) { bank_r13[s] = R[13]; bank_r14[s] = R[14]; bank_spsr[s] = CPSR; }
    for (int i = 0; i < 5; i++) bank_fiq_hi[i] = R[8 + i];
    bank_r13[SLOT_IRQ] = 0x03007FA0u; bank_r14[SLOT_IRQ] = 0u; bank_spsr[SLOT_IRQ] = 0u;
    bank_r13[SLOT_SVC] = 0x03007FE0u; bank_r14[SLOT_SVC] = 0u; bank_spsr[SLOT_SVC] = 0u;
}

/* Entrada de excepción: salva CPSR→SPSR[slot], LR según offset, enmascara
 * I/F (FIQ additionally), pasa a ARM y salta al vector. El dispatcher
 * continuará ejecutando el bloque del vector si existe (código ROM). */
static void gba_exception_enter(uint32_t slot, uint32_t mode_bits, uint32_t vector,
                                uint32_t lr_value, int mask_fiq) {
    uint32_t saved = CPSR;
    gba_dbg_trace(0x50000000u | ((vector >> 8) & 0x00FFFFFFu),
                  slot | (lr_value & 0x0FFFFFF0u));
    gba_banks_save();
    CPSR = (CPSR & ~0x1Fu) | mode_bits;
    CPSR |= CPSR_I;
    if (mask_fiq) CPSR |= CPSR_F;
    CPSR &= ~CPSR_T;                       /* el manejo de excepciones es ARM */
    gba_banks_load((int)slot);
    bank_spsr[slot] = saved;
    R[14] = lr_value;
    R[15] = vector;
}

/* Retorno de excepción (MOVS PC,Rx en modo excepción): CPSR ← SPSR, bancos,
 * PC = valor (bit0 ignorado en v4T; T viene del SPSR). */
void gba_exception_return(uint32_t pcval) {
    int s = gba_mode_slot(CPSR);
    if (s == SLOT_USR) { R[15] = pcval & ~1u; return; }
    uint32_t new_cpsr = bank_spsr[s];
    gba_banks_save();
    CPSR = new_cpsr;
    gba_banks_load(gba_mode_slot(new_cpsr));
    R[15] = pcval & ~1u;
    if (!(CPSR & CPSR_I)) gba_irq_due = 1u;   /* al habilitar I puede quedar una IRQ pendiente */
}

/* SWI/IRQ pendient: usado por gba_dp_exc desde el dispatcher */
uint32_t gba_dp_exc(uint32_t instr) {
    uint32_t res = gba_dp(instr, &CPSR);
    if (gba_mode_slot(CPSR) != SLOT_USR) gba_exception_return(res);
    else R[15] = res & ~1u;
    return res;
}

/* MRS Rd, CPSR/SPSR — con bancos ya implementados.
 * (fields: bit0=c NZCV, bit1=x round-robin [sin modelar], bit2=f FIQ, bit3=i IRQ) */
uint32_t gba_mrs(int spsr) {
    if (!spsr) return CPSR;
    int s = gba_mode_slot(CPSR);
    return s ? bank_spsr[s] : CPSR;
}

void gba_msr(uint32_t val, uint32_t fields, int use_spsr) {
    uint32_t src = use_spsr ? gba_mrs(1) : val;
    if (fields & 1u) CPSR = (CPSR & ~0xF0000000u) | (src & 0xF0000000u);
    if (fields & 2u) { /* x: no soportado en ARMv4T */ }
    if (fields & 4u) CPSR = (CPSR & ~CPSR_F) | (src & CPSR_F);
    if (fields & 8u) CPSR = (CPSR & ~CPSR_I) | (src & CPSR_I);
    if (!(CPSR & CPSR_I)) gba_irq_due = 1u;   /* entrada diferida al límite de bloque */
}

/* (la ruta sin-handler se inlinea en gba_check_irq: limpiar IF y salir con
 * MOVS-PC-style; ya no existe gba_irq_discard) */

/* IF/IE/IME viven en la ventana IO de gba_mem (0x04000200 IE, 0x04000202 IF —
 * W1C, 0x04000208 IME). El flag de software del BIOS vive en 0x03007FF8: el
 * IntrMain del juego lo OR-a al confirmar, y IntrWait/VBlankIntrWait esperan ahí. */

/* IntrMain emulado con el THUNK DEL BIOS verbatim (GBATEK «BIOS Interrupt
 * handling», rom 0x128):
 *   stmfd r13!,{r0-r3,r12,r14}   ; marco de 6 palabras en SP_irq
 *   add   r14,r15,0              ; R14 = 0x00000138 = retorno del handler
 *   ldr   r15,[0x03007FFC]       ; INTRT — ENTRADA EN ARM (LDR→PC no propaga
 *                                ;  bit0: «handler is called in ARM state»)
 * retorno interceptado por el dispatcher en la clave 0x138/0x139:
 *   ldmfd r13!,{r0-r3,r12,r14}
 *   subs  r15,r14,#4             ; CPSR←SPSR_irq, PC = R14_irq-4
 * R14_irq en formato HW: pending+4 en ambos estados (SUBS-4 re-ejecuta la
 * instrucción pendiente — en Thumb ese es el quirk real del 7TDMI).
 * La entrada se toma SOLO en frontera de bloque: pending = primer instr del
 * bloque pendiente, su clave existe por construcción. */
uint32_t gba_irq_due = 0;
uint32_t gba_irq_exit_pending = 0;
uint32_t gba_irq_exit_key = 0;         /* la clave centinela del thunk BIOS */

#define GBA_BIOS_IRQ_THUNK 0x00000138u

void gba_check_irq(void) {
    if (CPSR & CPSR_I) return;
    uint32_t ime = gba_rw(0x04000208) & 1u;
    if (!ime) return;
    uint16_t ie  = gba_rh(0x04000200);
    uint16_t iff = gba_rh(0x04000202);
    if (!(ie & iff)) return;
    uint32_t pending = (R[15] & ~1u);            /* instrucción pendiente (frontera) */
    gba_exception_enter(SLOT_IRQ, 0x12u, 0x00000018u, pending + 4u, 1);
    /* marco del thunk BIOS sobre SP_irq */
    uint32_t sp = (R[13] - 24u) & ~3u;
    gba_ww(sp +  0u, R[0]);  gba_ww(sp +  4u, R[1]);  gba_ww(sp +  8u, R[2]);
    gba_ww(sp + 12u, R[3]);  gba_ww(sp + 16u, R[12]); gba_ww(sp + 20u, R[14]);
    R[13] = sp;
    R[14] = GBA_BIOS_IRQ_THUNK;                  /* «add r14,r15,0» en 0x130 */
    uint32_t intrt = gba_rw(0x03007FFCu);
    if (intrt == 0 || intrt >= 0x09000000u) {   /* sin handler: limpiar IF y salir */
        io16(0x04000202, 0);
        uint32_t new_cpsr = bank_spsr[SLOT_IRQ];
        gba_banks_save();
        CPSR = new_cpsr;
        gba_banks_load(gba_mode_slot(new_cpsr));
        R[13] = (sp + 24u) & ~3u;
        return;
    }
    gba_irq_exit_pending = 1u;
    gba_irq_exit_key = GBA_BIOS_IRQ_THUNK;
    CPSR &= ~CPSR_T;                             /* el thunk llama SIEMPRE en ARM */
    R[15] = intrt & ~1u;                         /* ldr r15,[r0,-4] (v4T: bit0 no va a T) */
}

/* El thunk de vuelta (0x138-0x13C interceptado por el dispatcher). */
void gba_irq_exit(void) {
    uint32_t sp = R[13] & ~3u;
    R[0]  = gba_rw(sp +  0u);  R[1] = gba_rw(sp +  4u);  R[2] = gba_rw(sp +  8u);
    R[3]  = gba_rw(sp + 12u);  R[12] = gba_rw(sp + 16u);
    uint32_t lr = gba_rw(sp + 20u);
    R[13] = (sp + 24u) & ~3u;
    uint32_t new_cpsr = bank_spsr[SLOT_IRQ];
    gba_banks_save();
    CPSR = new_cpsr;
    gba_banks_load(gba_mode_slot(new_cpsr));
    R[15] = (lr - 4u) & ~1u;                     /* subs r15,r14,#4 */
    gba_irq_exit_pending = 0u;
}

void gba_raise_irq(uint32_t bit) {
    uint16_t iff = gba_rh(0x04000202);
    iff |= (uint16_t)(1u << bit);
    io16(0x04000202, iff);          /* escritura cruda: es un SET, no un ack W1C */
}

/* ¿Es `key` (PC|estado T) una dirección a la que puede haber código? */
static int gba_code_addr(uint32_t a) {
    return (a >= 0x02000000u && a < 0x03008000u) ||   /* EWRAM · IWRAM */
           (a >= 0x08000000u && a < 0x0E000000u) ||   /* ROM y espejos */
           (a < 0x00004000u);                          /* espejo BIOS */
}

/* Despacho de IntrMain (agbsdk InterruptMain en ROM, INTRT 0x08000248 →
 * copiado a IWRAM): su tabla vive en [0x03007438] y el juego solo la rellena
 * cuando ejecuta su init de interrupciones. Antes de eso la base vale 0/1 y el
 * callback sale del espejo BIOS o de VRAM (medido 0x06110000) — saltar ahí es
 * el UNDEF que cada vblank reiniciaba el lazo arranque↔IntrMain, y el hilo
 * principal nunca llegaba a inicializar la tabla.
 * El `BX R0` del despacho puede ser la clave del bloque (cuando el blob está
 * clonado en IWRAM el bloque entero cubre 0x03003500..0x03003600) o su dirección
 * de retorno (0x08000374 en ROM: el BX está al final del bloque 0x08000320).
 * Devolvemos por la ruta del thunk BIOS: restaurar SPSR_irq (el blob hizo
 * `msr CPSR_c` con SYS+I+D antes del BX) y caer en la centinela 0x139, que el
 * dispatcher atiende con gba_irq_exit(). El marco de 5 palabras del blob queda
 * en la pila; es transitorio hasta que el juego inicialice la tabla.
 * Devuelve 1 si el dispatcher debe continuar, 0 si el destino es válido. */
uint32_t gba_intr_dispatch_guard(uint32_t key) {
    uint32_t pc = key & ~1u;
    int in_blob = (pc >= 0x08000248u && pc < 0x080003a0u) ||   /* ROM */
                  (pc >= 0x03003500u && pc < 0x03003600u);     /* clon IWRAM */
    if (!in_blob || (CPSR & CPSR_T)) return 0u;
    /* El blob pasa a SYS con I+D enmascarados (`msr CPSR_c`, 0x08000358) ANTES de
     * su `BX R0`, así que aquí el modo no es IRQ sino SYS/USR. */
    if ((CPSR & 0x1Fu) != 0x1Fu && (CPSR & 0x1Fu) != 0x13u) return 0u;
    uint32_t t = R[0] & ~1u;
    if (gba_code_addr(t)) return 0u;
#if defined(GBA_NO_FILE) && defined(GBA_TRACE)
    { extern void gba_dbg_trace(uint32_t, uint32_t);
      gba_dbg_trace(0x5A000000u | (key & 0x00FFFFFFu), R[0]); }
#endif
    gba_exception_return(bank_spsr[SLOT_IRQ]);
    R[14] = GBA_BIOS_IRQ_THUNK + 1u;
    R[15] = R[14] & ~1u;
    return 1u;
}


/* ==========================================================================
 * BIOS EMULADO (SWI) — reimplementación en C de las llamadas BIOS del BIOS
 * de GBA (arm BiosMain) usadas por ROMs comerciales. El código recompilado
 * llama gba_swi() y continúa en la instrucción siguiente (equivalente al
 * MOVS PC,R14_svc del BIOS real). Los waits (Halt/IntrWait) bombean el
 * dispatcher hasta que la condición de IRQ se cumple.
 * ========================================================================== */

extern void gba_exec_quantum(void);        /* definido en recompiled.c */
extern uint32_t gba_undef_blocks;
extern void gba_recomp_restart_entry(void);/* recompiled.c */

/* SWI 02h Halt / 03h Stop: el BIOS suspende el CPU hasta el siguiente IRQ.
 * Aquí se bombea el dispatcher con límite duro para no colgar si nunca llega. */
static void gba_swi_halt(void) {
    int guard = 0;
    while (guard++ < 600) {
        if (gba_undef_blocks) break;
        gba_exec_quantum();
        if (!gba_running) break;
        if (gba_rh(0x04000200) & gba_rh(0x04000202)) break;   /* IE & IF */
    }
}

/* SWI 04h IntrWait (r0: 0=acepta flag viejo, 1=espera NUEVO; r1=máscara de
 * flags; r1=0 → cualquiera) y SWI 05h VBlankIntrWait = IntrWait(1,1).
 * GBATEK: fuerza IME=1, espera sobre el flag de software del BIOS
 * [0x03007FF8] (lo actualiza el IntrMain del juego al confirmar) y limpia los
 * bits esperados al volver. */
static void gba_swi_intrwait(uint32_t discard, uint32_t mask) {
    gba_wh(0x04000208, 1u);                            /* IME = 1 (el BIOS lo fuerza) */
    uint32_t m = mask ? (mask & 0x3FFFu) : 0x3FFFu;
    if (discard) gba_wh(0x03007FF8u, 0u);              /* descarta flags viejos */
    int guard = 0;
    for (;;) {
        if (gba_rh(0x03007FF8u) & m) break;
        if (gba_undef_blocks) break;
        gba_exec_quantum();
        if (!gba_running) break;
        if (++guard > 600) break;                      /* tope documentado: sin IRQ no cuelga */
    }
    uint16_t b = gba_rh(0x03007FF8u);
    gba_wh(0x03007FF8u, (uint16_t)(b & ~m));           /* limpiar los bits esperados */
}

/* SWI 01h RegisterRamReset — GBATEK verbatim: resetea I/O y RAM según R0 y
 * SIEMPRE fuerza DISPCNT=0080h (pantalla en blanco, sea cual sea R0). NO toca
 * [0x03007E00..0x03007FFF]. R0: bit0 EWRAM · bit1 IWRAM · bit2 PAL · bit3 VRAM ·
 * bit4 OAM · bit5 SIO (a modo de propósito general) · bit6 sonido · bit7 resto.
 * Devuelve al llamante (envoltorio `SWI 1; BX LR` del juego). Es lo que FireRed
 * llama al arranque con R0=0xFF — no un SoftReset. */
static void gba_swi_reg_ram_reset(uint32_t f) {
    io16(0x04000000, 0x0080u);                                  /* blank forzado */
    if (!f) return;
    if (f & 0x01u) memset(&gba_mem[0x02000000u], 0, 0x40000u);  /* EWRAM 256K */
    if (f & 0x02u) memset(&gba_mem[0x03000000u], 0, 0x7E00u);   /* IWRAM sin tope 0x200 */
    if (f & 0x04u) memset(&gba_mem[0x05000000u], 0, 0x400u);    /* paleta */
    if (f & 0x08u) memset(&gba_mem[0x06000000u], 0, 0x18000u);  /* VRAM 96K */
    if (f & 0x10u) memset(&gba_mem[0x07000000u], 0, 0x400u);    /* OAM */
    if (f & 0x20u) {                                           /* SIO */
        for (uint32_t a = 0x04000120u; a < 0x04000160u; a += 2) io16(a, 0);
        io16(0x04000134, 0x8000u);                              /* RCNT modo GP */
    }
    if (f & 0x40u) {                                           /* sonido (PSG+DS+SOUNDBIAS+WAVE) */
        for (uint32_t a = 0x04000060u; a < 0x040000B0u; a += 2) io16(a, 0);
        af_head[0] = af_tail[0]; af_head[1] = af_tail[1];       /* FIFOs vacíos */
    }
    if (f & 0x80u) {                                           /* resto de I/O */
        for (uint32_t a = 0x04000000u; a < 0x04000060u; a += 2) io16(a, 0);
        for (uint32_t a = 0x040000B0u; a < 0x04000120u; a += 2) io16(a, 0);
        for (uint32_t a = 0x04000160u; a < 0x04000200u; a += 2) io16(a, 0);
        for (uint32_t a = 0x04000200u; a < 0x0400020Cu; a += 2) io16(a, 0);
        io16(0x04000130, 0x03FFu);                              /* KEYINPUT: suelto */
        for (int i = 0; i < 4; i++) { tim_run[i] = 0; tim_rem[i] = 0; tim_count[i] = 0; }
        af_rate = 18120u;
        io16(0x04000000, 0x0080u);                              /* blank otra vez */
    }
}

/* 0x0B CpuSet: src=r0 dst=r1 cnt=r2. GBATEK verbatim: count=cnt&0x1FFFF,
 * bit24 Fixed Source Address (0=Copy, 1=Fill by WORD[r0]), bit26 Datasize
 * (0=16bit, 1=32bit). OJO: el bit26 está invertido respecto a lo que uno
 * esperaría — 1 significa PALABRAS (32-bit), no medios. Medido: con la rama
 * al revés FireRed corrompía todas sus copias secundarias (0x081DC114→
 * 0x030028E0, 0x08007E0x→0x03005F50/0x030062A0/0x03007080) y el salto pendiente
 * salía 0x06110000 (VRAM) en cada vblank. */
static void gba_swi_cpuset(void) {
    uint32_t src = R[0], dst = R[1], cnt = R[2];
    uint32_t n = cnt & 0x1FFFFu;
    int fill = (cnt >> 24) & 1, word = (cnt >> 26) & 1;
    gba_dbg_trace(0x0B000000u | (src & 0x00FFFFFFu), dst);
    if (!word) {
        uint16_t v = (uint16_t)gba_rh(src);
        for (uint32_t i = 0; i < n; i++) { uint32_t d = dst + i * 2; if (!fill) v = gba_rh(src + i * 2); gba_wh(d, v); }
    } else {
        uint32_t v = gba_rw(src);
        for (uint32_t i = 0; i < n; i++) { uint32_t d = dst + i * 4; if (!fill) v = gba_rw(src + i * 4); gba_ww(d, v); }
    }
}

/* 0x0C CpuFastSet: SIEMPRE 32-bit, transfiere de a bloques de 8 palabras.
 * GBATEK: bits 16-22 = nº de bloques (máx 127 → 4064 palabras), bit 30 =
 * 0=Copy 1=Fill por WORD[r0]. Antes se usaba `cnt >> 5` sin enmascarar, que
 * contaba también los bits de control → copias kilométricas. */
static void gba_swi_cpufastset(void) {
    uint32_t src = R[0], dst = R[1], cnt = R[2];
    uint32_t words = ((cnt >> 16) & 0x7Fu) * 8u;
    int fill = (cnt >> 30) & 1;
    gba_dbg_trace(0x0C000000u | (src & 0x00FFFFFFu), dst);
    uint32_t v = gba_rw(src);
    for (uint32_t i = 0; i < words; i++) {
        uint32_t s = src + i * 4, d = dst + i * 4;
        if (fill) gba_ww(d, v);
        else gba_ww(d, gba_rw(s));
    }
}

/* 0x11/0x12 LZ77 (VRam escribe de a pares). src=r0 dst=r1 */
static void gba_swi_lz77(int vram) {
    uint32_t src = R[0], dst = R[1];
    uint32_t hdr = gba_rw(src);
    uint32_t len = (hdr >> 8) & 0xFFFFFFu;
    if (len > 0x800000u) { gba_dbg_trace(0x11000000u | src, hdr); len = 0x800000u; }  /* basura: tope */
    src += 4;
    uint32_t done = 0;
    while (done < len) {
        if ((done & 0xFFFFF) == 0xFFFFF) gba_dbg_trace(0x11100000u | src, dst + done);
        uint8_t flags = gba_rb(src++);
        for (int b = 0; b < 8 && done < len; b++) {
            if (!(flags & (1 << (7 - b)))) {
                gba_wb(dst + done, gba_rb(src++)); done++;
            } else {
                uint16_t d = gba_rh(src); src += 2;
                uint32_t cnt = (d >> 12) + 3u;
                uint32_t back = 0x1000u - (d & 0xFFFu);
                for (uint32_t i = 0; i < cnt && done < len; i++, done++)
                    gba_wb(dst + done, gba_rb(dst + done - back));
                if (vram && (done & 1)) { /* VRam: pares */ }
            }
        }
    }
    if (vram) { /* alineado a 16 bits: ya escrito de a bytes */ }
}

/* 0x10 BitUnpack: tipo=r2&7? (BIOS: r2 tipo<<16? — GBATEK: R2 = len<<3 | tipo<<16?)
 * Implementación GBATEK: src=r0 dst=r1 len=r2<<3 tipo=(r2>>16)&0xFFFF (0 RLE,1 4bit,2 8bit) */
static void gba_swi_bitunpack(void) {
    uint32_t src = R[0], dst = R[1], ctrl = R[2];
    uint32_t len = (ctrl << 3) & 0xFFFFu;
    uint32_t type = (ctrl >> 16) & 0xFFFFu;
    uint32_t done = 0;
    if (type == 0) {                      /* RLE por bits */
        while (done < len) {
            uint16_t c = gba_rh(src); src += 2;
            if (c & 0x8000u) {
                uint32_t cnt = (c & 0xFFFu) + 1u;
                uint8_t v = gba_rb(src++);
                for (uint32_t i = 0; i < cnt && done < len; i++, done++) gba_wb(dst + done, v);
            } else {
                uint32_t cnt = (c & 0x3FFFu) + 1u;
                for (uint32_t i = 0; i < cnt && done < len; i++, done++) gba_wb(dst + done, gba_rb(src++));
            }
        }
    } else if (type == 1) {               /* 4-bit delta */
        while (done < len) {
            uint8_t b = gba_rb(src++);
            int8_t d0 = (int8_t)(b << 4), d1 = (int8_t)(b & 0xF0);
            for (int i = 0; i < 2 && done < len; i++, done++) {
                uint8_t base = done ? gba_rb(dst + done - 1) : 0;
                gba_wb(dst + done, (uint8_t)(base + (i ? d1 : d0)));
            }
        }
    } else {                              /* 8-bit delta */
        while (done < len) {
            int8_t d = (int8_t)gba_rb(src++);
            uint8_t base = done ? gba_rb(dst + done - 1) : 0;
            gba_wb(dst + done, (uint8_t)(base + d)); done++;
        }
    }
}

/* ángulo BIOS: 0x100 = 360° */
static double gba_ang(uint32_t a8) { return (a8 & 0xFFu) * (2.0 * 3.14159265358979323846 / 256.0); }

/* 0x0E BgAffineSet: src = 7 halfwords {tx,ty,dx,xr,yr,dy,alpha} (4.12 fijo),
 * dst = {pa,pb,pc,pd (8.8), x,y (8.8)} ×16 bytes. */
static void gba_swi_bgaffine(void) {
    uint32_t src = R[0], dst = R[1], n = R[2] & 0xFFu;
    if (R[2] == 0) n = 1;                 /* TODO: caso n=0 usa R3 como flag */
    for (uint32_t i = 0; i < n; i++) {
        int32_t tx = (int16_t)gba_rh(src + 0), ty = (int16_t)gba_rh(src + 2);
        int32_t dx = (int16_t)gba_rh(src + 4), xr = (int16_t)gba_rh(src + 6);
        int32_t yr = (int16_t)gba_rh(src + 8), dy = (int16_t)gba_rh(src + 10);
        uint32_t alpha = gba_rh(src + 12);
        double a = gba_ang(alpha);
        int32_t pa = (int32_t)llround(cos(a) * dx / 16.0);
        int32_t pb = (int32_t)llround(-sin(a) * dy / 16.0);
        int32_t pc = (int32_t)llround(sin(a) * dx / 16.0);
        int32_t pd = (int32_t)llround(cos(a) * dy / 16.0);
        src += 16;
        gba_wh(dst + 0, (uint16_t)pa); gba_wh(dst + 2, (uint16_t)pb);
        gba_wh(dst + 4, (uint16_t)pc); gba_wh(dst + 6, (uint16_t)pd);
        int32_t x = (tx << 8) - ((pa * xr + pb * yr) >> 8);
        int32_t y = (ty << 8) - ((pc * xr + pd * yr) >> 8);
        gba_ww(dst + 8, (uint32_t)x);
        gba_ww(dst + 12, (uint32_t)y);
        dst += 16;
    }
}

/* 0x0F ObjAffineSet: src = {sx,sy,_,alpha} halfwords (1.8? -> x/… ), dst 4×s16 */
static void gba_swi_objaffine(void) {
    uint32_t src = R[0], dst = R[1], n = R[2] & 0xFFu;
    if (R[2] == 0) n = 1;
    for (uint32_t i = 0; i < n; i++) {
        uint32_t sx = gba_rh(src + 0), sy = gba_rh(src + 2);
        uint32_t alpha = gba_rh(src + 4);
        double a = gba_ang(alpha);
        int32_t pa = (int32_t)llround(cos(a) * sx);
        int32_t pb = (int32_t)llround(sin(a) * sy);
        int32_t pc = (int32_t)llround(-sin(a) * sx);
        int32_t pd = (int32_t)llround(cos(a) * sy);
        src += 8;
        gba_wh(dst + 0, (uint16_t)pa); gba_wh(dst + 2, (uint16_t)pc);
        gba_wh(dst + 4, (uint16_t)pb); gba_wh(dst + 6, (uint16_t)pd);
        dst += 8;
    }
}

#if defined(GBA_TRACE) && defined(GBA_NO_FILE)
uint32_t gba_trace_swi_last = 0;      /* último SWI invocado: explica una clave nula */
#endif
void gba_swi(uint32_t num, uint32_t addr) {
    gba_dbg_trace(0x57000000u | (num & 0xFFu), R[0]);
#if defined(GBA_TRACE) && defined(GBA_NO_FILE)
    gba_trace_swi_last = num;
#endif
    gba_swi_enter(num, addr);
    gba_dbg_trace(0x4F000000u | ((R[15] >> 8) & 0x00FFFFFFu), R[15]);
    switch (num & 0xFFu) {
        case 0x00: {                                       /* SoftReset (BIOS 00h) */
            /* GBATEK verbatim, anclado contra su texto original + mGBA
             * hle-bios.s + VBA-M BIOS_SoftReset (2026-10-20): limpia los 200h
             * bytes altos de IWRAM (pilas, flags del BIOS, INTRT incluido),
             * pone R0-R12 a 0, SP por modo (SYS=0x03007F00, IRQ=0x03007FA0,
             * SVC=0x03007FE0), LR/SPSR de IRQ y SVC a 0, entra en modo SYS ARM
             * con I/F enmascarados y salta con BX R14, donde R14 =
             * [0x03007FFA] ? 0x02000000 (multiboot) : 0x08000000 (ROM).
             * NO devuelve al envoltorio del juego.
             * [0x03007F00] no es ninguna «dirección de reinicio» (RSB): es el
             * SP de SYS. La «RSB» de la doc anterior era un mito nacido de la
             * numeración SWI corrida +1 que había aquí. */
            uint32_t mb = gba_mem[0x03007FFAu];             /* se lee antes de borrarla */
            memset(&gba_mem[0x03007E00u], 0, 0x200u);
            for (int i = 0; i < 13; i++) R[i] = 0u;
            gba_banks_save();
            CPSR = 0x1Fu | CPSR_I | CPSR_F;
            bank_r13[SLOT_IRQ] = 0x03007FA0u; bank_r14[SLOT_IRQ] = 0u; bank_spsr[SLOT_IRQ] = 0u;
            bank_r13[SLOT_SVC] = 0x03007FE0u; bank_r14[SLOT_SVC] = 0u; bank_spsr[SLOT_SVC] = 0u;
            R[13] = 0x03007F00u; R[14] = 0u;
            if (mb) {
                /* multiboot: entraría en WRAM; si no hay bloque levantado el
                 * dispatcher para con UNDEF — honesto (TODO). Ojo: el BX LR del
                 * envoltorio pisa R[15] tras volver gba_swi; al implementar
                 * multiboot hará falta un flag forzado como gba_reset_requested. */
                R[15] = 0x02000000u;
            } else {
                gba_reset_requested = 1u;  /* el dispatcher re-entra en el entry del ROM */
            }
            gba_dbg_trace(0x5A000000u | (mb ? 2u : 1u), R[15]);
            return;
        }
        case 0x01: gba_swi_reg_ram_reset(R[0]); break;      /* RegisterRamReset: SÍ devuelve */
        /* Numeración REAL del BIOS GBA (texto GBATEK + mGBA hle-bios.s + VBA-M,
         * comprobado 2026-10-20): 00 SoftReset, 01 RegisterRamReset, 02 Halt,
         * 03 Stop, 04 IntrWait, 05 VBlankIntrWait, 06 Div, 07 DivArm, 08 Sqrt,
         * 09 ArcTan, 0A ArcTan2, 0B CpuSet, 0C CpuFastSet, 0D GetBiosChecksum,
         * 0E BgAffineSet, 0F ObjAffineSet, 10 BitUnpack, 11/12 LZ77,
         * 13 Huffman, 14/15 RL, 16-18 Diff*, 25 MultiBoot, 26 HardReset,
         * 27 CustomHalt. La tabla «corregida» anterior ponía SoftReset en 01:
         * FireRed hace SWI 1 = RegisterRamReset(0xFF) al arranque (devuelve);
         * ejecutado como SoftReset era el bucle de re-arranque. */
        case 0x02: gba_swi_halt(); break;                   /* Halt */
        case 0x03: gba_swi_halt(); break;                   /* Stop (aprox: igual que Halt) */
        case 0x04: gba_swi_intrwait(R[0], R[1]); break;     /* IntrWait */
        case 0x05: gba_swi_intrwait(1u, 1u); break;         /* VBlankIntrWait */
        case 0x06: {                                        /* Div */
            int32_t n = (int32_t)R[0], d = (int32_t)R[1];
            if (d == 0) { R[0] = 0xFFFFFFFFu; R[1] = 0; R[3] = 0xFFFFFFFFu; break; }
            if (d == -1 && n == (int32_t)0x80000000) { R[0] = 0x80000000u; R[1] = 0; R[3] = 0x80000000u; break; }
            int32_t q = n / d, r = n % d;
            R[0] = (uint32_t)q; R[1] = (uint32_t)r; R[3] = (uint32_t)(q < 0 ? -q : q);
            break;
        }
        case 0x07: {                                        /* DivArm */
            int32_t d = (int32_t)R[0], n = (int32_t)R[1];
            if (d == 0) { R[0] = 0xFFFFFFFFu; R[1] = 0; R[3] = 0xFFFFFFFFu; break; }
            if (d == -1 && n == (int32_t)0x80000000) { R[0] = 0x80000000u; R[1] = 0; R[3] = 0x80000000u; break; }
            int32_t q = n / d, r = n % d;
            R[0] = (uint32_t)q; R[1] = (uint32_t)r; R[3] = (uint32_t)(q < 0 ? -q : q);
            break;
        }
        case 0x08: {                                        /* Sqrt */
            uint32_t v = R[0], r = 0, m = 1u << 30;
            while (m > v) m >>= 2;
            while (m != 0) { if (v >= r + m) { v -= r + m; r = (r >> 1) + m; } else r >>= 1; m >>= 2; }
            R[0] = r; R[1] = v;
            break;
        }
        case 0x09: {                                        /* ArcTan: r0=tan(0x4000=1) → r1=ángulo/360°*0x10000 */
            int32_t t = (int32_t)R[0];
            double rad = atan((double)t / 65536.0);
            R[0] = (uint32_t)(int32_t)(rad * (16384.0 / 3.14159265358979));
            break;
        }
        case 0x0A: {                                        /* ArcTan2 */
            int32_t x = (int32_t)R[0], y = (int32_t)R[1];
            double rad = atan2((double)y, (double)x);
            R[0] = (uint32_t)(int32_t)(rad * (32768.0 / 3.14159265358979));
            break;
        }
        case 0x0B: gba_swi_cpuset(); break;
        case 0x0C: gba_swi_cpufastset(); break;
        case 0x0D: R[0] = 0xBAAE187Fu; break;               /* checksum BIOS GBA/SP (GBATEK) */
        case 0x0E: gba_swi_bgaffine(); break;
        case 0x0F: gba_swi_objaffine(); break;
        case 0x10: gba_swi_bitunpack(); break;
        case 0x11: gba_swi_lz77(0); break;
        case 0x12: gba_swi_lz77(1); break;
        case 0x13: break;                                   /* TODO: HuffmanUnComp (BIOS 13h;
                                                              * «OddFix» solo existe en MGBA/
                                                              * GB-Player, no en GBA) */
        default: break;                                     /* TODO: resto de SWI BIOS */
    }
    /* SoftReset (00h) termina saltando a su dirección de reinicio; el resto del
     * BIOS cae al vector 0x18, que restaura CPSR y PC. */
    if (num != 0x00) R[15] = GBA_BIOS_RET_KEY & ~1u;
    gba_dbg_trace(0x52000000u | ((R[15] >> 8) & 0x00FFFFFFu), R[15] | ((CPSR & 0x1Fu) << 4));
}
