/* Arithmetic oracle for ARM7TDMI multiply. C is architecturally undefined
 * on flag-setting multiplies and is deliberately masked only when executed. */
#include <stdint.h>
#include <inttypes.h>
#include <stdio.h>
#include <string.h>

static int condition(unsigned c,uint32_t psr){
    int n=(psr>>31)&1,z=(psr>>30)&1,carry=(psr>>29)&1,v=(psr>>28)&1;
    const int passed[]={z,!z,carry,!carry,n,!n,v,!v,carry&&!z,!carry||z,
        n==v,n!=v,!z&&n==v,z||n!=v,1};
    return passed[c];
}
static int64_t signed_word(uint32_t value){
    return value<UINT32_C(0x80000000)?(int64_t)value:(int64_t)value-INT64_C(0x100000000);
}
int main(void){
    uint32_t key,r0,r1,lo,hi,psr;
    unsigned cond,s;
    char kind[8];
    while(scanf("%" SCNx32 " %u %7s %u %" SCNx32 " %" SCNx32 " %" SCNx32 " %" SCNx32 " %" SCNx32,
            &key,&cond,kind,&s,&r0,&r1,&lo,&hi,&psr)==9){
        uint32_t mask=UINT32_MAX;
        if(condition(cond,psr)){
            const int wide=kind[0]=='u'||kind[0]=='s';
            uint64_t result=(kind[0]=='s')?(uint64_t)(signed_word(r0)*signed_word(r1)):(uint64_t)r0*r1;
            if(wide){
                if(kind[3]=='a')result+=((uint64_t)hi<<32)|lo;
                lo=(uint32_t)result;
                hi=(uint32_t)(result>>32);
            }else{
                if(!strcmp(kind,"mla"))result+=hi;
                result=(uint32_t)result;
                if(key&1)r0=(uint32_t)result;else lo=(uint32_t)result;
            }
            if(s){
                psr=(psr&UINT32_C(0x3fffffff))|((result>>(wide?63:31))?UINT32_C(0x80000000):0)
                    |(!result?UINT32_C(0x40000000):0);
                mask&=~UINT32_C(0x20000000);
            }
        }
        printf("%08" PRIx32 " %08" PRIx32 " %08" PRIx32 " %08" PRIx32 " %08" PRIx32 "\n",
            r0,r1,lo,hi,psr&mask);
    }
    return !feof(stdin);
}
