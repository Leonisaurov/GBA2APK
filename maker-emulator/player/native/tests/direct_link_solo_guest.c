/* SPDX-License-Identifier: CC0-1.0 */
#include <stdint.h>
typedef uint16_t u16;
#define REG(a) (*(volatile u16*)(0x04000000+(a)))
void main(void) {
    REG(0x134)=0x8000; // idle GPIO, independent of Link contender
    REG(0)=0x0403;  // mode 3, BG2
    REG(0x84)=0x80;    // enable PSG square channel
    REG(0x80)=0x1177;
    REG(0x82)=2;
    REG(0x62)=0xF080;
    REG(0x64)=0x8400;
    for (;;) {
        u16 keys=REG(0x130);
        *(volatile u16*)0x06000014=(keys&1)?0x03e0:0x001f;
        *(volatile uint8_t*)0x0e000008=(keys&1)?0x72:0x43;
        while (REG(6)>=160) {}
        while (REG(6)<160) {}
    }
}
