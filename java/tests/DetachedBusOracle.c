#include <stdint.h>
#include <inttypes.h>
#include <stdio.h>
#include <string.h>
static uint32_t read_le(const uint8_t *b,unsigned at,unsigned n){
    uint32_t result=0;
    for(unsigned i=0;i<n;i++)result|=(uint32_t)b[at+i]<<(8*i);
    return result;
}
static void write_le(uint8_t *b,unsigned at,unsigned n,uint32_t x){
    for(unsigned i=0;i<n;i++)b[at+i]=(uint8_t)(x>>(8*i));
}
static uint32_t rotate(uint32_t x,unsigned bits){return bits?(x>>bits)|(x<<(32-bits)):x;}
static uint32_t signed_extend(uint32_t x,unsigned width){
    return x&(1u<<(width-1))?x|(~0u<<width):x;
}
int main(void){
    uint32_t key,off,index,write;char name[8];
    while(scanf("%" SCNx32 " %7s %" SCNu32 " %" SCNu32 " %" SCNx32,&key,name,&off,&index,&write)==5){
        uint8_t b[]={0x55,0x66,0x77,0x88,0x80,0xa5,0xff,0x00};
        const unsigned len=strchr(name,'b')?1:strchr(name,'h')?2:4;
        const unsigned at=off&~(len-1);
        const int swap=!strncmp(name,"swp",3);
        uint32_t dst=0xababababu;
        if(swap||!strncmp(name,"ldr",3)){
            if(!strcmp(name,"ldrsb")||(!strcmp(name,"ldrsh")&&(off&1)))dst=signed_extend(b[off],8);
            else if(!strcmp(name,"ldrsh"))dst=signed_extend(read_le(b,at,2),16);
            else dst=rotate(read_le(b,at,len),(off-at)*8);
        }
        if(swap||!strncmp(name,"str",3))write_le(b,at,len,write);
        printf("%08" PRIx32 " %08" PRIx32 " %08" PRIx32 "\n",dst,read_le(b,0,4),read_le(b,4,4));
    }
    return !feof(stdin);
}
