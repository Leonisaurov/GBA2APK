#include "gba.h"
#include <string.h>

/* PPU registers (IO) */
#define DISPCNT  0x00
#define DISPSTAT 0x04
#define VCOUNT   0x06
#define BG0CNT   0x08
#define BG1CNT   0x0A
#define BG2CNT   0x0C
#define BG3CNT   0x0E
#define BG0HOFS  0x10
#define BG0VOFS  0x12
#define BG1HOFS  0x14
#define BG1VOFS  0x16
#define BG2HOFS  0x18
#define BG2VOFS  0x1A
#define BG3HOFS  0x1C
#define BG3VOFS  0x1E

static inline uint16_t io(GBA* g, int off){ return g->io[off/2]; }

/* Render a frame */
void gba_render(GBA* g){
    uint16_t dispcnt = io(g, DISPCNT);
    int mode = dispcnt & 7;
    int bg_enable = (dispcnt >> 8) & 0xF;
    int obj_enable = (dispcnt >> 12) & 1;
    int obj_1d = (dispcnt >> 6) & 1;

    /* clear framebuffer to backdrop color (palette[0]) */
    uint16_t backdrop = *(uint16_t*)&g->palette[0];
    for (int i=0;i<GBA_WIDTH*GBA_HEIGHT;i++) g->fb[i]=backdrop;

    if (mode <= 1) {
        /* Mode 0/1: tile backgrounds */
        for (int bg=0; bg<4; bg++){
            if (!(bg_enable & (1<<bg))) continue;
            if (mode==1 && bg==3) continue; /* mode1: bg0,1,2 text; bg3 off */
            /* read BGxCNT */
            int cnt_off = 0x08 + bg*2;
            uint16_t cnt = io(g, cnt_off);
            int charbase = (cnt & 0x03) * 0x4000; /* in VRAM units (16K) -> 0x4000 bytes */
            /* charbase in bytes: block * 0x4000 */
            int screenbase = ((cnt >> 8) & 0x1F) * 0x800; /* 2K per screen block */
            int size = (cnt >> 14) & 3; /* 0:256x256,1:512x256,2:256x512,3:512x512 */
            int bpp = (cnt & (1<<7)) ? 8 : 4; /* color mode */
            int palette_base = (cnt >> 7) & 1; /* for 4bpp, palette offset? actually palette bank */
            /* hofs/vofs */
            int hofs = io(g, 0x10 + bg*4);
            int vofs = io(g, 0x12 + bg*4);

            int mapw = (size & 1) ? 512 : 256;
            int maph = (size & 2) ? 512 : 256;

            for (int y=0; y<GBA_HEIGHT; y++){
                for (int x=0; x<GBA_WIDTH; x++){
                    int mx = (x + hofs) % mapw;
                    int my = (y + vofs) % maph;
                    int tilex = mx / 8;
                    int tiley = my / 8;
                    int inx = mx % 8;
                    int iny = my % 8;
                    /* screen block index */
                    int block_x = tilex / 32;
                    int block_y = tiley / 32;
                    int block_idx = block_y*2 + block_x;
                    int local_tx = tilex % 32;
                    int local_ty = tiley % 32;
                    int map_offset = screenbase + block_idx*0x800 + (local_ty*32 + local_tx)*2;
                    uint16_t entry = *(uint16_t*)&g->vram[map_offset];
                    int tile_num = entry & 0x3FF;
                    int hflip = (entry >> 10) & 1;
                    int vflip = (entry >> 11) & 1;
                    int pal = (entry >> 12) & 0xF;
                    int px = hflip ? (7 - inx) : inx;
                    int py = vflip ? (7 - iny) : iny;
                    /* get pixel color index */
                    int color_idx;
                    if (bpp == 4){
                        /* 4bpp: 32 bytes per tile, 4 bits per pixel */
                        int tile_offset = charbase + tile_num * 32;
                        int byte = g->vram[tile_offset + py*4 + px/2];
                        color_idx = (px & 1) ? (byte >> 4) : (byte & 0xF);
                        if (color_idx == 0) continue; /* transparent */
                        /* palette: pal*16 + color_idx, in palette RAM (bg palette at 0x05000000) */
                        uint16_t color = *(uint16_t*)&g->palette[(pal*32) + color_idx*2];
                        /* alpha? just overwrite for now (priority ignored) */
                        g->fb[y*GBA_WIDTH + x] = color;
                    } else {
                        /* 8bpp: 64 bytes per tile */
                        int tile_offset = charbase + tile_num * 64;
                        color_idx = g->vram[tile_offset + py*8 + px];
                        if (color_idx == 0) continue;
                        uint16_t color = *(uint16_t*)&g->palette[color_idx*2];
                        g->fb[y*GBA_WIDTH + x] = color;
                    }
                }
            }
        }
    } else if (mode >= 3 && mode <= 5) {
        /* Bitmap modes: mode 3 (240x160 16bpp), mode 4 (8bpp indexed), mode 5 (160x128 16bpp) */
        if (mode == 3) {
            /* VRAM 0x06000000, 16bpp, 240x160 */
            for (int i=0;i<GBA_WIDTH*GBA_HEIGHT;i++){
                g->fb[i] = *(uint16_t*)&g->vram[i*2];
            }
        } else if (mode == 4) {
            /* 8bpp indexed, page 0 or 1 */
            int page = (dispcnt >> 4) & 1;
            int base = page * 0xA000;
            for (int i=0;i<GBA_WIDTH*GBA_HEIGHT;i++){
                uint8_t idx = g->vram[base + i];
                if (idx==0) continue;
                g->fb[i] = *(uint16_t*)&g->palette[idx*2];
            }
        } else if (mode == 5) {
            /* 160x128 16bpp, page 0/1 */
            int page = (dispcnt >> 4) & 1;
            int base = page * 0xA000;
            for (int y=0;y<128;y++){
                for (int x=0;x<160;x++){
                    g->fb[y*GBA_WIDTH + x] = *(uint16_t*)&g->vram[base + (y*160+x)*2];
                }
            }
        }
    }

    /* Sprites (OBJ) */
    if (obj_enable) {
        /* OAM: 128 sprites, each 8 bytes (or 6 used + 2 attr) */
        /* Simplified: render 8x8/16x16 4bpp sprites */
        /* Draw from last to first (priority) */
        for (int s=127; s>=0; s--){
            uint16_t attr0 = *(uint16_t*)&g->oam[s*8];
            uint16_t attr1 = *(uint16_t*)&g->oam[s*8+2];
            uint16_t attr2 = *(uint16_t*)&g->oam[s*8+4];
            int shape = (attr0>>14)&3;
            int mode_s = (attr0>>10)&3; /* 0 normal, 1 semi, 2 window, 3 prohibited */
            if (mode_s == 3) continue;
            int y = attr0 & 0xFF;
            if (y >= 160) y -= 256;
            int x = attr1 & 0x1FF;
            if (x >= 240) x -= 512;
            int size = (attr1>>14)&3;
            /* dimensions by shape/size */
            int w=8,h=8;
            if (shape==0){ /* square */
                if (size==0){w=8;h=8;} else if(size==1){w=16;h=16;} else if(size==2){w=32;h=32;} else {w=64;h=64;}
            } else if (shape==1){ /* horizontal */
                if (size==0){w=16;h=8;} else if(size==1){w=32;h=8;} else if(size==2){w=32;h=16;} else {w=64;h=32;}
            } else if (shape==2){ /* vertical */
                if (size==0){w=8;h=16;} else if(size==1){w=8;h=32;} else if(size==2){w=16;h=32;} else {w=32;h=64;}
            }
            int tile = attr2 & 0x3FF;
            int pal = (attr2 >> 12) & 0xF;
            int hflip = (attr1>>12)&1;
            int vflip = (attr1>>13)&1;
            int priority = (attr2 >> 10) & 3;
            int charbase = (io(g, DISPCNT) & 0x0100) ? 0x10000 : 0x14000; /* OBJ char base */
            /* char base block: DISPCNT bit8 (OBJ char base 0=0x06010000, 1=0x06014000) */
            /* Actually obj char base: bit 6 of DISPCNT? DISPCNT bit6 = OBJ char base (0=0x06010000,1=0x06014000) */
            charbase = ((dispcnt>>6)&1) ? 0x14000 : 0x10000;
            for (int ty=0; ty<h; ty++){
                for (int tx=0; tx<w; tx++){
                    int sx = x + (hflip ? (w-1-tx) : tx);
                    int sy = y + (vflip ? (h-1-ty) : ty);
                    if (sx<0||sx>=GBA_WIDTH||sy<0||sy>=GBA_HEIGHT) continue;
                    int tile_x = (hflip ? (w-1-tx) : tx) / 8;
                    int tile_y = (vflip ? (h-1-ty) : ty) / 8;
                    int inx = (hflip ? (w-1-tx) : tx) % 8;
                    int iny = (vflip ? (h-1-ty) : ty) % 8;
                    int tile_index;
                    if (obj_1d) {
                        /* 1D mapping */
                        int tiles_per_row = w/8;
                        tile_index = tile + tile_y * (tiles_per_row) + tile_x;
                    } else {
                        tile_index = tile + tile_y * 32 + tile_x;
                    }
                    int tile_offset = charbase + tile_index * 32;
                    int byte = g->vram[tile_offset + iny*4 + inx/2];
                    int color_idx = (inx&1) ? (byte>>4) : (byte&0xF);
                    if (color_idx == 0) continue; /* transparent */
                    uint16_t color = *(uint16_t*)&g->palette[0x200 + (pal*32) + color_idx*2]; /* OBJ palette at 0x05000200 */
                    /* semi-transparent? ignore for now */
                    g->fb[sy*GBA_WIDTH + sx] = color;
                }
            }
        }
    }
}

/* Call render at VBlank */
void gba_render_frame(GBA* g){ gba_render(g); }
