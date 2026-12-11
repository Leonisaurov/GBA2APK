/* SPDX-License-Identifier: CC0-1.0 */
#include <stdint.h>
typedef uint16_t u16;
typedef uint32_t u32;
#define IO16(a) (*(volatile u16*)(0x04000000+(a)))
#define VCOUNT IO16(0x006)
#define CNT IO16(0x128)
#define SEND IO16(0x12a)
#define RCNT IO16(0x134)
#define IF IO16(0x202)
#define SRAM (*(volatile uint8_t*)0x0e000008)
#define BATTERY_PAYLOAD (*(volatile uint8_t*)0x0e00000c)
#define STAT ((volatile u32*)0x02000000)
#define BUSY 0x80
#define READY 0x08
#define IRQ 0x4000
#define MULTI 0x2000
#ifndef HOLDOUT_THREE_CABLES
#define HOLDOUT_THREE_CABLES 0
#endif

static void frame(void) {
    while (VCOUNT>=160) {}
    while (VCOUNT<160) {}
    ++STAT[5];
}
static void fail(unsigned code) {
    STAT[4]=code;
    for (;;) {}
}
static u16 word(unsigned role,unsigned session,unsigned baud) {
    return (u16)((role ? 0x9100 : 0x7200) | (session<<4) | baud);
}
void main(void) {
    unsigned session, f, baud, limit;
    volatile unsigned settle;
    STAT[0]=0x52424e4c; // LNBR
    ++STAT[1];         // boot exactly once, even after guest re-enters Link
    STAT[2]=0; STAT[3]=0; STAT[4]=0; STAT[5]=0; STAT[6]=0; STAT[7]=0;
    SRAM=(uint8_t)(LOCAL_ROLE?0xae:0x62);
    for (session=0;session<(HOLDOUT_THREE_CABLES?3:2);++session) {
        STAT[3]=session+1;
        RCNT=0x8000;
        for (f=0;f<(session?4:2);++f) frame();
        RCNT=0;
        CNT=MULTI|IRQ;
        STAT[3]=0x100 + session;
        for (baud=0;baud<(HOLDOUT_THREE_CABLES?(session==1?1:session==2?3:4):4);++baud) {
            frame();
            IF=0x80;
            SEND=word(LOCAL_ROLE,session,baud);
            CNT=MULTI|IRQ|baud;
            limit=200000;
            while (!(CNT&READY) && --limit) {}
            if (!limit || (((CNT>>4)&3)!=LOCAL_ROLE)) fail(1);
            if (!LOCAL_ROLE) {
                for (settle=0;settle<1024;++settle) { __asm__ volatile("nop"); }
                CNT=MULTI|IRQ|baud|BUSY;
            }
            limit=200000;
            while (!(IF&0x80) && --limit) {}
            if (!limit || (CNT&(0x40|BUSY))) fail(2);
            if (IO16(0x120)!=word(0,session,baud) || IO16(0x122)!=word(1,session,baud) ||
                IO16(0x124)!=0xffff || IO16(0x126)!=0xffff) fail(3);
            IF=0x80;
            if (SRAM!=(LOCAL_ROLE?0xae:0x62)) fail(4);
            // Guest intentionally stores only information received via its
            // multiplayer registers; it cannot see its peer's private SRAM.
            BATTERY_PAYLOAD=(uint8_t)(IO16(0x120 + (LOCAL_ROLE ? 0 : 2)));
            ++STAT[2];
            STAT[6] |= (u32)1 << (session*4+baud);
        }
    }
    STAT[3]=0x200;
    RCNT=0x8000;
    frame();
    STAT[7]=1;
    for (;;) {}
}
