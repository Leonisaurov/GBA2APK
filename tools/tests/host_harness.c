/* Ejecuta el mismo dispatcher y runtime C del APK, enlazados con libc. */
#include "gba_runtime.h"
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

extern uint32_t gba_blocks_run, gba_undef_blocks, gba_running, gba_last_key, gba_cycles;
typedef struct { uint32_t key, cpsr, block; int found; } Trace;
static Trace ring[64];
static unsigned trace_index, trace_count, frame, failures;
static uint32_t limit;
static int capped, bad_mode;
static uint32_t arm_lo, arm_hi;

int gba_host_probe(uint32_t key, uint32_t cpsr, uint32_t block, int found) {
    ring[trace_index] = (Trace){key, cpsr, block, found};
    trace_index = (trace_index + 1) % 64;
    if (trace_count < 64) trace_count++;
    if (block >= limit) capped = 1;
    uint32_t address = key & ~1u;
    if ((key & 1u) && address >= arm_lo && address <= arm_hi) {
        fprintf(stderr, "MODE block=%u key=%08x cpsr=%08x: se esperaba ARM\n", block, key, cpsr);
        bad_mode = 1;
    }
    return capped || bad_mode;
}

static void check(const char *test, int ok) {
    printf("%s %s\n", ok ? "PASS" : "FAIL", test);
    failures += !ok;
}

static void hardware(void) {
    uint32_t old_cycle = gba_cycles;
    gba_wh(0x04000004, (uint16_t)(160u << 8));
    gba_cycles = GBA_VBLANK_CYCLE-1;
    int before = !(gba_rh(0x04000004) & 1);
    gba_cycles++;
    check("PPU: DISPSTAT/VCOUNT coherentes en lectura de 8, 16 y 32 bits",
          before && (gba_rb(0x04000004) & 5) == 5 && (gba_rh(0x04000004) & 5) == 5 &&
          (gba_rw(0x04000004) & 0xffff0005u) == ((160u << 16) | 5u));
    gba_cycles = 227u * GBA_LINE_CYCLES;
    check("PPU: el indicador VBlank se apaga en la linea 227", !(gba_rh(0x04000004u) & 1));
    gba_cycles = old_cycle;
    gba_wh(0x04000004, 0);
    gba_wh(0x04000000, 0x0080);
    gba_render();
    const uint16_t *fb = gba_get_fb_ptr();
    check("PPU: blanco forzado", fb[0] == 0x7fff && fb[GBA_W*GBA_H-1] == 0x7fff);
    gba_wh(0x04000000, 0x0403);
    gba_wh(0x06000000, 0x001f);
    gba_wh(0x06000002, 0x03e0);
    gba_render();
    check("PPU: bitmap modo 3", fb[0] == 0x001f && fb[1] == 0x03e0);
    gba_wh(0x05000000, 0x4210);
    gba_wh(0x0600a000, 0x7c00);
    gba_wh(0x06013ffe, 0x03e0);
    gba_wh(0x04000000, 0x0415);
    gba_render();
    check("PPU: modo 5 RGB555, segunda pagina y limites 160x128",
          fb[0] == 0x7c00 && fb[127*GBA_W+159] == 0x03e0 &&
          fb[160] == 0x4210 && fb[128*GBA_W] == 0x4210);

    gba_ww(0x02000000, 0x11223344);
    gba_ww(0x02000004, 0x55667788);
    gba_ww(0x040000d4, 0x02000000); // DMA3 source
    gba_ww(0x040000d8, 0x03000000); // DMA3 dest
    gba_wh(0x040000dc, 2);
    gba_wh(0x040000de, 0x9400);    // enable, 32-bit, VBlank, sin IRQ
    check("DMA: espera VBlank", gba_rw(0x03000000) == 0);
    gba_hw_vblank();
    check("DMA: VBlank copia dos palabras sin IRQ",
          gba_rw(0x03000000) == 0x11223344 && gba_rw(0x03000004) == 0x55667788 &&
          !(gba_rh(0x04000202) & 0x0801) && !(gba_rh(0x040000de) & 0x8000));
    gba_ww(0x040000d8, 0x03000010);
    gba_wh(0x040000de, 0xc500);    // inmediato, IRQ, 32-bit, origen fijo
    check("DMA: origen fijo e IRQ inmediata",
          gba_rw(0x03000010) == 0x11223344 && gba_rw(0x03000014) == 0x11223344 &&
          (gba_rh(0x04000202) & 0x0800));

    gba_ww(0x040000d4, 0x02000000);
    gba_ww(0x040000d8, 0x03000020);
    gba_ww(0x040000dc, 0x96600001); // VBlank, repeat, dst inc/reload, 1 word
    gba_hw_vblank();
    int first = gba_rw(0x03000020) == 0x11223344;
    gba_hw_vblank();
    check("DMA: repeticion avanza fuente, reinicia destino", first &&
          gba_rw(0x03000020) == 0x55667788 && gba_rw(0x03000024) == 0);
    gba_wh(0x040000de, 0);

    gba_wh(0x04000100, 0xffff);
    gba_wh(0x04000102, 0x0081);    // timer 0: /64 sin IRQ
    gba_hw_advance(1);
    check("Timer: divisor 64 y sin IRQ", gba_rh(0x04000100) == 0xffff &&
          !(gba_rh(0x04000202) & 0x10));
    gba_hw_advance(63);
    check("Timer: desborde sin IRQ deshabilitada", !(gba_rh(0x04000202) & 0x10));
    gba_wh(0x04000102, 0);
    gba_wh(0x04000104, 0xfffe);
    gba_wh(0x04000106, 0x00c4);    // timer 1: cascada con IRQ
    gba_wh(0x04000102, 0x00c1);    // timer 0: /64 con IRQ
    gba_hw_advance(64);
    check("Timer: cascada solo ante desborde", gba_rh(0x04000104) == 0xffff &&
          (gba_rh(0x04000202) & 0x30) == 0x10);
    gba_hw_advance(64);
    check("Timer: desborde en cascada", gba_rh(0x04000104) == 0xfffe &&
          (gba_rh(0x04000202) & 0x30) == 0x30);
    gba_wh(0x04000102, 0); gba_wh(0x04000106, 0);
    gba_runtime_set_keys(1 | 8);
    gba_wh(0x04000130, 0);
    check("Botones: A/Start activos en bajo, KEYINPUT no escribible",
          gba_rh(0x04000130) == 0x03f6);
    gba_runtime_set_keys(0);

    uint8_t pcm[16];
    while (gba_audio_drain(pcm, sizeof(pcm))) {}
    gba_ww(0x040000a0, 0x000000ff);
    gba_ww(0x04000100, 0x0080fffe);
    gba_hw_advance(2);
    check("Audio: muestra Direct Sound con signo", gba_audio_drain(pcm, sizeof(pcm)) == 2 &&
          pcm[0] == 0xf0 && pcm[1] == 0xff);
    gba_wh(0x04000102, 0);

    gba_wh(0x04000000, 0x0403);
    gba_render();
}

static int ppm(const char *path) {
    FILE *out = fopen(path, "wb");
    if (!out) return 0;
    fprintf(out, "P6\n%d %d\n255\n", GBA_W, GBA_H);
    const uint16_t *fb = gba_get_fb_ptr();
    for (int i = 0; i < GBA_W * GBA_H; i++) {
        unsigned c = fb[i];
        fputc((c & 31) * 255 / 31, out);
        fputc(((c >> 5) & 31) * 255 / 31, out);
        fputc(((c >> 10) & 31) * 255 / 31, out);
    }
    int ok = !ferror(out);
    return fclose(out) == 0 && ok;
}

int main(int argc, char **argv) {
    if (argc != 10) return 2;
    FILE *in = fopen(argv[1], "rb");
    if (!in) { perror(argv[1]); return 2; }
    if (fseek(in, 0, SEEK_END)) return 2;
    long n = ftell(in);
    if (n < 192 || n > 32*1024*1024 || fseek(in, 0, SEEK_SET)) {
        fprintf(stderr, "Tamaño de ROM no admitido\n"); fclose(in); return 2;
    }
    uint8_t *rom = malloc((size_t)n);
    if (!rom || fread(rom, 1, (size_t)n, in) != (size_t)n) { fclose(in); free(rom); return 2; }
    fclose(in);
    unsigned frames = (unsigned)strtoul(argv[2], NULL, 10);
    limit = (uint32_t)strtoul(argv[3], NULL, 10);
    int synthetic = !strcmp(argv[4], "1");
    arm_lo = (uint32_t)strtoul(argv[7], NULL, 16);
    arm_hi = (uint32_t)strtoul(argv[8], NULL, 16);
    const char *inputs = argv[9];
    gba_runtime_init(rom, (uint32_t)n);
    gba_recomp_start();
    gba_cpu_banks_init();
    for (frame = 0; frame < frames && gba_running; frame++) {
        unsigned when, keys;
        int used = 0;
        if (sscanf(inputs, "%u:%x,%n", &when, &keys, &used) == 2 && used && when == frame) {
            gba_runtime_set_keys((uint16_t)keys);
            inputs += used;
        }
        int complete = gba_runtime_step_frame();
        printf("FRAME %u pc=%08x cpsr=%08x r0=%08x r1=%08x r7=%08x blocks=%u undef=%u dispcnt=%04x complete=%d\n",
               frame, R[15], CPSR, R[0], R[1], R[7], gba_blocks_run, gba_undef_blocks, gba_rh(0x04000000), complete);
        if (!complete && gba_running) {
            fprintf(stderr, "No se alcanzó VBlank dentro del límite de yields\n");
            failures++;
            break;
        }
    }
    int wrote = !strcmp(argv[5], "-") || ppm(argv[5]);
    if (!wrote) perror(argv[5]);
    if (synthetic) {
        check("ARM/Thumb: POP, LDR pc y LDM pc preservan su modo; BX lo cambia",
              R[5] == 0x51 && R[6] == 0x62 && R[7] == 0x73 &&
              R[3] == 0x08000298 && !(CPSR & 0x20) && R[15] == 0x0800034c);
        check("BIOS: SWI Div y retorno a Thumb", R[0] == 7 && R[1] == 2);
        check("Dispatcher: sin destinos sin traducir", !gba_undef_blocks && !capped);
        const uint16_t *video = gba_get_fb_ptr();
        check("ROM -> C -> runtime -> framebuffer: franjas RGB555",
              gba_rh(0x04000000) == 0x403 && video[0] == 0x1f &&
              video[48*GBA_W] == 0x3e0 && video[112*GBA_W] == 0x7c00 &&
              video[GBA_W*GBA_H-1] == 0x7c00);
        hardware();
    }
    if (capped) fprintf(stderr, "Límite de bloques alcanzado\n");
    if (gba_undef_blocks || failures || capped || bad_mode || !strcmp(argv[6], "1")) {
        for (unsigned j = 0; j < trace_count; j++) {
            Trace t = ring[(trace_index + 64 - trace_count + j) % 64];
            fprintf(stderr, "TRACE block=%u key=%08x cpsr=%08x found=%d\n",
                    t.block, t.key, t.cpsr, t.found);
        }
    }
    free(rom);
    return !wrote ? 2 : failures || gba_undef_blocks || capped || bad_mode ? 1 : 0;
}
