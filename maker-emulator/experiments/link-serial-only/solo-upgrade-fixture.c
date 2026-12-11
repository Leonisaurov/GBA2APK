/* SPDX-License-Identifier: CC0-1.0 */
/* Solo update fixture: a real A gesture produces a saved green scene. */
#include <stdint.h>
typedef uint16_t u16;
#define IO16(a) (*(volatile u16*)(0x04000000+(a)))
#define VCOUNT IO16(0x006)
#define KEYINPUT IO16(0x130)
#define VRAM ((volatile u16*)0x06000000)
static void frame(void) {
    while (VCOUNT>=160) {}
    while (VCOUNT<160) {}
}
static void picture(u16 color,int aButton) {
    /* Draw status plus large, centered A as an input cue. Stable status
     * colors: blue/amber wait, cyan transfer, green verified, red error. */
    for (unsigned i=0;i<240U*160U;++i) VRAM[i]=color;
    if(!aButton)return;
    const unsigned glyph[7]={14,17,17,31,17,17,17};
    for(unsigned y=0;y<7;++y)for(unsigned x=0;x<5;++x)
        if(glyph[y]&(1U<<(4-x)))
            for(unsigned yy=0;yy<8;++yy)for(unsigned xx=0;xx<8;++xx)
                VRAM[(52+y*8+yy)*240+100+x*8+xx]=0x7fff;
}

void main(void) {
    IO16(0)=0x0403;
    picture(0x7c00,1);
    while (!(KEYINPUT&1)) frame();
    while (KEYINPUT&1) frame();
    picture(0x03e0,0);
    for(;;) frame();
}
