#ifndef GBA_H
#define GBA_H

#include <stdint.h>
#include <stdlib.h>

#define GBA_WIDTH  240
#define GBA_HEIGHT 160

/* Memory sizes */
#define BIOS_SIZE   (16*1024)
#define EWRAM_SIZE  (256*1024)
#define IWRAM_SIZE  (32*1024)
#define VRAM_SIZE   (96*1024)
#define OAM_SIZE    (1024)
#define PALETTE_SIZE (1024)
#define ROM_MAX     (32*1024*1024)
#define SRAM_SIZE   (64*1024)

typedef struct {
    uint8_t bios[BIOS_SIZE];
    uint8_t ewram[EWRAM_SIZE];
    uint8_t iwram[IWRAM_SIZE];
    uint8_t vram[VRAM_SIZE];
    uint8_t oam[OAM_SIZE];
    uint8_t palette[PALETTE_SIZE];
    uint8_t *rom;
    uint32_t rom_size;
    uint8_t sram[SRAM_SIZE];

    /* CPU */
    uint32_t R[16];
    uint32_t cpsr;
    uint32_t spsr;
    int thumb;
    /* banked regs */
    uint32_t banked_r[6][7]; /* 6 modes x 7 banked (r8-r14) */
    uint32_t banked_spsr[6];
    int mode;

    /* IO */
    uint16_t io[512]; /* 0x04000000..0x040003FF */

    /* Timers */
    struct { uint16_t reload, counter; uint16_t ctrl; int prescaler, cycles; } timer[4];

    /* DMA */
    struct { uint32_t src, dst, count; uint16_t ctrl; } dma[4];

    /* Interrupts */
    uint16_t ie, ifl, ime;

    /* PPU state */
    int vcount;
    int cycles;
    uint16_t dispstat;

    /* Input */
    uint16_t keys;

    /* Framebuffer output (RGB565) */
    uint16_t fb[GBA_WIDTH*GBA_HEIGHT];

    /* Save type */
    int save_type; /* 0=sram, 1=flash, 2=eeprom */
    int flash_state;
    int flash_cmd;

    /* Halt */
    int halted;
    int stop;
} GBA;

GBA* gba_create(void);
void gba_destroy(GBA* gba);
void gba_load_rom(GBA* gba, const uint8_t* data, uint32_t size);
void gba_load_bios(GBA* gba, const uint8_t* data);
void gba_reset(GBA* gba);
void gba_run_frame(GBA* gba);
void gba_set_keys(GBA* gba, uint16_t keys);
const uint16_t* gba_get_fb(GBA* gba);

/* Memory access */
uint8_t  gba_read8(GBA* gba, uint32_t addr);
uint16_t gba_read16(GBA* gba, uint32_t addr);
uint32_t gba_read32(GBA* gba, uint32_t addr);
void gba_write8(GBA* gba, uint32_t addr, uint8_t val);
void gba_write16(GBA* gba, uint32_t addr, uint16_t val);
void gba_write32(GBA* gba, uint32_t addr, uint32_t val);

/* Save */
void gba_save(GBA* gba, const char* path);
void gba_load_save(GBA* gba, const char* path);

/* PPU */
void gba_render(GBA* gba);

#endif
