/* SPDX-License-Identifier: CC0-1.0. Synthetic display and mailbox heartbeat. */
#include <stdint.h>
#define MMIO(a) (*(volatile uint16_t*)(0x04000000u+(a)))
#define VIDEO ((volatile uint16_t*)0x06000000u)
#define B ((volatile uint8_t*)0x0203ff00u)
#define W(off) (*(volatile uint16_t*)(B+(off)))
#define L(off) (*(volatile uint32_t*)(B+(off)))

void main(void){
    MMIO(0)=0x0403;
    for(unsigned i=0;i<240*160;i++)VIDEO[i]=0x1c08;
    W(40)=2; W(42)=10; W(44)=11; W(46)=1;
    const char lab_name[8]={'S','y','n','L','a','b','4',0};
    for(int i=0;i<8;i++)B[240+i]=(uint8_t)lab_name[i];
    for(;;){
        while(MMIO(6)>=160){} while(MMIO(6)<160){}
        L(32)=L(32)+1;
        /* Purple indicates the synthetic guest, never a commercial fixture. */
        for(unsigned y=32;y<66;y++)
            for(unsigned x=32;x<90;x++)VIDEO[y*240+x]=0x641f;
    }
}
