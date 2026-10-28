#include "gba.h"
#include <string.h>

static inline int in_range(uint32_t a, uint32_t s, uint32_t e) { return a >= s && a < e; }

uint8_t gba_read8(GBA* g, uint32_t addr) {
    addr &= 0x0FFFFFFF; /* mask region */
    if (in_range(addr, 0x00000000, 0x00004000)) return g->bios[addr];
    if (in_range(addr, 0x02000000, 0x02040000)) return g->ewram[addr-0x02000000];
    if (in_range(addr, 0x03000000, 0x03008000)) return g->iwram[addr-0x03000000];
    if (in_range(addr, 0x04000000, 0x04000400)) return (uint8_t)(g->io[(addr-0x04000000)/2] >> ((addr&1)*8));
    if (in_range(addr, 0x05000000, 0x05000400)) return g->palette[addr-0x05000000];
    if (in_range(addr, 0x06000000, 0x06018000)) return g->vram[addr-0x06000000];
    if (in_range(addr, 0x07000000, 0x07000400)) return g->oam[addr-0x07000000];
    if (in_range(addr, 0x08000000, 0x0A000000)) { uint32_t o=addr-0x08000000; if (o < g->rom_size) return g->rom[o]; return 0; }
    if (in_range(addr, 0x0A000000, 0x0C000000)) { uint32_t o=addr-0x0A000000; if (o < g->rom_size) return g->rom[o % g->rom_size]; return 0; }
    if (in_range(addr, 0x0C000000, 0x0E000000)) { uint32_t o=addr-0x0C000000; if (o < g->rom_size) return g->rom[o % g->rom_size]; return 0; }
    if (in_range(addr, 0x0E000000, 0x0E010000)) return g->sram[addr-0x0E000000];
    return 0;
}

uint16_t gba_read16(GBA* g, uint32_t addr) {
    if (addr & 1) { /* unaligned: two byte reads */ return gba_read8(g,addr) | (gba_read8(g,addr+1)<<8); }
    addr &= 0x0FFFFFFF;
    if (in_range(addr, 0x00000000, 0x00004000)) { uint16_t* p=(uint16_t*)&g->bios[addr]; return *p; }
    if (in_range(addr, 0x02000000, 0x02040000)) { uint16_t* p=(uint16_t*)&g->ewram[addr-0x02000000]; return *p; }
    if (in_range(addr, 0x03000000, 0x03008000)) { uint16_t* p=(uint16_t*)&g->iwram[addr-0x03000000]; return *p; }
    if (in_range(addr, 0x04000000, 0x04000400)) return g->io[(addr-0x04000000)/2];
    if (in_range(addr, 0x05000000, 0x05000400)) { uint16_t* p=(uint16_t*)&g->palette[addr-0x05000000]; return *p; }
    if (in_range(addr, 0x06000000, 0x06018000)) { uint16_t* p=(uint16_t*)&g->vram[addr-0x06000000]; return *p; }
    if (in_range(addr, 0x07000000, 0x07000400)) { uint16_t* p=(uint16_t*)&g->oam[addr-0x07000000]; return *p; }
    if (in_range(addr, 0x08000000, 0x0A000000)) { uint32_t o=addr-0x08000000; if (o+1 < g->rom_size) { uint16_t* p=(uint16_t*)&g->rom[o]; return *p; } return 0; }
    if (in_range(addr, 0x0A000000, 0x0C000000)) { uint32_t o=(addr-0x0A000000)%g->rom_size; if (o+1<g->rom_size){uint16_t*p=(uint16_t*)&g->rom[o];return *p;} return 0;}
    if (in_range(addr, 0x0C000000, 0x0E000000)) { uint32_t o=(addr-0x0C000000)%g->rom_size; if (o+1<g->rom_size){uint16_t*p=(uint16_t*)&g->rom[o];return *p;} return 0;}
    if (in_range(addr, 0x0E000000, 0x0E010000)) { uint16_t* p=(uint16_t*)&g->sram[addr-0x0E000000]; return *p; }
    return 0;
}

uint32_t gba_read32(GBA* g, uint32_t addr) {
    if (addr & 3) {
        /* unaligned: read as bytes */
        return gba_read8(g,addr) | (gba_read8(g,addr+1)<<8) | (gba_read8(g,addr+2)<<16) | (gba_read8(g,addr+3)<<24);
    }
    addr &= 0x0FFFFFFF;
    if (in_range(addr, 0x00000000, 0x00004000)) { uint32_t* p=(uint32_t*)&g->bios[addr]; return *p; }
    if (in_range(addr, 0x02000000, 0x02040000)) { uint32_t* p=(uint32_t*)&g->ewram[addr-0x02000000]; return *p; }
    if (in_range(addr, 0x03000000, 0x03008000)) { uint32_t* p=(uint32_t*)&g->iwram[addr-0x03000000]; return *p; }
    if (in_range(addr, 0x04000000, 0x04000400)) { return g->io[(addr-0x04000000)/2] | (g->io[(addr-0x04000000)/2+1]<<16); }
    if (in_range(addr, 0x05000000, 0x05000400)) { uint32_t* p=(uint32_t*)&g->palette[addr-0x05000000]; return *p; }
    if (in_range(addr, 0x06000000, 0x06018000)) { uint32_t* p=(uint32_t*)&g->vram[addr-0x06000000]; return *p; }
    if (in_range(addr, 0x07000000, 0x07000400)) { uint32_t* p=(uint32_t*)&g->oam[addr-0x07000000]; return *p; }
    if (in_range(addr, 0x08000000, 0x0A000000)) { uint32_t o=addr-0x08000000; if (o+3<g->rom_size){uint32_t*p=(uint32_t*)&g->rom[o];return *p;} return 0;}
    if (in_range(addr, 0x0A000000, 0x0C000000)) { uint32_t o=(addr-0x0A000000)%g->rom_size; if (o+3<g->rom_size){uint32_t*p=(uint32_t*)&g->rom[o];return *p;} return 0;}
    if (in_range(addr, 0x0C000000, 0x0E000000)) { uint32_t o=(addr-0x0C000000)%g->rom_size; if (o+3<g->rom_size){uint32_t*p=(uint32_t*)&g->rom[o];return *p;} return 0;}
    if (in_range(addr, 0x0E000000, 0x0E010000)) { uint32_t* p=(uint32_t*)&g->sram[addr-0x0E000000]; return *p; }
    return 0;
}

void gba_write8(GBA* g, uint32_t addr, uint8_t val) {
    addr &= 0x0FFFFFFF;
    if (in_range(addr, 0x02000000, 0x02040000)) { g->ewram[addr-0x02000000]=val; return; }
    if (in_range(addr, 0x03000000, 0x03008000)) { g->iwram[addr-0x03000000]=val; return; }
    if (in_range(addr, 0x04000000, 0x04000400)) { uint16_t* p=&g->io[(addr-0x04000000)/2]; if (addr&1) *p=(*p&0x00FF)|(val<<8); else *p=(*p&0xFF00)|val; return; }
    if (in_range(addr, 0x05000000, 0x05000400)) { g->palette[addr-0x05000000]=val; return; }
    if (in_range(addr, 0x06000000, 0x06018000)) { g->vram[addr-0x06000000]=val; return; }
    if (in_range(addr, 0x07000000, 0x07000400)) { g->oam[addr-0x07000000]=val; return; }
    if (in_range(addr, 0x0E000000, 0x0E010000)) { g->sram[addr-0x0E000000]=val; return; }
}

void gba_write16(GBA* g, uint32_t addr, uint16_t val) {
    if (addr & 1) { gba_write8(g,addr,val); gba_write8(g,addr+1,val>>8); return; }
    addr &= 0x0FFFFFFF;
    if (in_range(addr, 0x02000000, 0x02040000)) { uint16_t* p=(uint16_t*)&g->ewram[addr-0x02000000]; *p=val; return; }
    if (in_range(addr, 0x03000000, 0x03008000)) { uint16_t* p=(uint16_t*)&g->iwram[addr-0x03000000]; *p=val; return; }
    if (in_range(addr, 0x04000000, 0x04000400)) { g->io[(addr-0x04000000)/2]=val; return; }
    if (in_range(addr, 0x05000000, 0x05000400)) { uint16_t* p=(uint16_t*)&g->palette[addr-0x05000000]; *p=val; return; }
    if (in_range(addr, 0x06000000, 0x06018000)) { uint16_t* p=(uint16_t*)&g->vram[addr-0x06000000]; *p=val; return; }
    if (in_range(addr, 0x07000000, 0x07000400)) { uint16_t* p=(uint16_t*)&g->oam[addr-0x07000000]; *p=val; return; }
    if (in_range(addr, 0x0E000000, 0x0E010000)) { uint16_t* p=(uint16_t*)&g->sram[addr-0x0E000000]; *p=val; return; }
}

void gba_write32(GBA* g, uint32_t addr, uint32_t val) {
    if (addr & 3) { gba_write8(g,addr,val); gba_write8(g,addr+1,val>>8); gba_write8(g,addr+2,val>>16); gba_write8(g,addr+3,val>>24); return; }
    addr &= 0x0FFFFFFF;
    if (in_range(addr, 0x02000000, 0x02040000)) { uint32_t* p=(uint32_t*)&g->ewram[addr-0x02000000]; *p=val; return; }
    if (in_range(addr, 0x03000000, 0x03008000)) { uint32_t* p=(uint32_t*)&g->iwram[addr-0x03000000]; *p=val; return; }
    if (in_range(addr, 0x04000000, 0x04000400)) { g->io[(addr-0x04000000)/2]=val; g->io[(addr-0x04000000)/2+1]=val>>16; return; }
    if (in_range(addr, 0x05000000, 0x05000400)) { uint32_t* p=(uint32_t*)&g->palette[addr-0x05000000]; *p=val; return; }
    if (in_range(addr, 0x06000000, 0x06018000)) { uint32_t* p=(uint32_t*)&g->vram[addr-0x06000000]; *p=val; return; }
    if (in_range(addr, 0x07000000, 0x07000400)) { uint32_t* p=(uint32_t*)&g->oam[addr-0x07000000]; *p=val; return; }
    if (in_range(addr, 0x0E000000, 0x0E010000)) { uint32_t* p=(uint32_t*)&g->sram[addr-0x0E000000]; *p=val; return; }
}
