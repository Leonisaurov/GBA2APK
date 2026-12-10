/* SPDX-License-Identifier: CC0-1.0 */
/* Authored emulator-only diagnostic cartridge. Hold at GPIO until an A
 * edge, so a person can securely pair the two foreground players first. */
#include <stdint.h>
typedef uint16_t u16;
typedef uint32_t u32;
#define IO16(a) (*(volatile u16*)(0x04000000+(a)))
#define VCOUNT IO16(0x006)
#define CNT IO16(0x128)
#define SEND IO16(0x12a)
#define KEYINPUT IO16(0x130)
#define RCNT IO16(0x134)
#define IF IO16(0x202)
#define SRAM (*(volatile uint8_t*)0x0e000008)
#define BATTERY_PAYLOAD (*(volatile uint8_t*)0x0e00000c)
#define STAT ((volatile u32*)0x02000000)
#define VRAM ((volatile u16*)0x06000000)
#define BUSY 0x80
#define READY 0x08
#define IRQ 0x4000
#define MULTI 0x2000

static void frame(void) {
    while (VCOUNT>=160) {}
    while (VCOUNT<160) {}
    ++STAT[5];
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
static void fail(unsigned code) {
    STAT[4]=code;
    RCNT=0x8000;
    picture(0x001f,0);
    for (;;) { frame(); }
}
static void wait_a(unsigned round) {
    RCNT=0x8000;
    STAT[3]=0x11+round;
    picture(round?0x03ff:0x7c00,1);
    // Both edges are required for both rounds. A held from before the gate
    // cannot launch either round, and cannot trigger reentry by accident.
    while (!(KEYINPUT&1)) frame();
    while (KEYINPUT&1) frame();
    ++STAT[8];
}
static u16 word(unsigned role,unsigned session,unsigned baud) {
    return (u16)((role ? 0x9100 : 0x7200) | (session<<4) | baud);
}
void main(void) {
    IO16(0)=0x0403;
    STAT[0]=0x414b4e4c;
    ++STAT[1];
    for(unsigned i=2;i<9;++i) STAT[i]=0;
    SRAM=(uint8_t)(LOCAL_ROLE?0xae:0x62);
    for (unsigned session=0;session<2;++session) {
        wait_a(session);
        picture(0x7fe0,0);
        RCNT=0;
        CNT=MULTI|IRQ;
        STAT[3]=0x100+session;
        // Android user and desktop operator may press A seconds apart.
        // Stay in guest handshake instead of timing out before cable ready.
        while (!(CNT&READY)) frame();
        for (unsigned baud=0;baud<4;++baud) {
            frame();
            IF=0x80;
            SEND=word(LOCAL_ROLE,session,baud);
            CNT=MULTI|IRQ|baud;
            while (!(CNT&READY)) frame();
            if (((CNT>>4)&3)!=LOCAL_ROLE) fail(1);
            if (!LOCAL_ROLE) {
                for (volatile unsigned settle=0;settle<1024;++settle) { __asm__ volatile("nop"); }
                CNT=MULTI|IRQ|baud|BUSY;
            }
            unsigned limit=2000000;
            while (!(IF&0x80) && --limit) {}
            if (!limit || (CNT&(0x40|BUSY))) fail(2);
            if (IO16(0x120)!=word(0,session,baud) || IO16(0x122)!=word(1,session,baud) ||
                IO16(0x124)!=0xffff || IO16(0x126)!=0xffff) fail(3);
            IF=0x80;
            if (SRAM!=(LOCAL_ROLE?0xae:0x62)) fail(4);
            BATTERY_PAYLOAD=(uint8_t)IO16(0x120+(LOCAL_ROLE?0:2));
            ++STAT[2];
            STAT[6]|=(u32)1<<(session*4+baud);
        }
    }
    RCNT=0x8000;
    picture(0x03e0,0);
    STAT[3]=0x200;
    frame();
    STAT[7]=1;
    for (;;) { frame(); }
}
