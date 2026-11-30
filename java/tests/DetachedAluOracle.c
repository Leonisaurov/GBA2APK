#include <stdint.h>
#include <inttypes.h>
#include <limits.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    uint32_t key,a,b,psr,d;
    char op[8];
    while(scanf("%" SCNx32 " %" SCNu32 " %7s %" SCNx32 " %" SCNx32 " %" SCNx32,
                 &key,&d,op,&a,&b,&psr)==6){
        uint32_t result,carry=(psr>>29)&1,overflow=(psr>>28)&1;
        if(!strcmp(op,"and")) result=a&b;
        else if(!strcmp(op,"xor")) result=a^b;
        else if(!strcmp(op,"or")) result=a|b;
        else if(!strcmp(op,"bic")) result=a&~b;
        else{
            if(!strcmp(op,"rsb")||!strcmp(op,"rsc")){uint32_t t=a;a=b;b=t;}
            const int subtract=strchr("sr",op[0])!=NULL;
            const unsigned borrow=(!strcmp(op,"sbc")||!strcmp(op,"rsc"))?!carry:0;
            const unsigned extra=!strcmp(op,"adc")?carry:0;
            int64_t range;
            if(subtract){
                uint64_t rhs=(uint64_t)b+borrow;
                result=(uint32_t)((uint64_t)a-rhs);
                carry=(uint64_t)a>=rhs;
                range=(int64_t)(int32_t)a-(int64_t)(int32_t)b-borrow;
            }else{
                uint64_t sum=(uint64_t)a+b+extra;
                result=(uint32_t)sum;carry=sum>UINT32_MAX;
                range=(int64_t)(int32_t)a+(int64_t)(int32_t)b+extra;
            }
            overflow=range<INT32_MIN||range>INT32_MAX;
        }
        psr=(psr&UINT32_C(0x0fffffff))|(result&UINT32_C(0x80000000))|
            (result==0?UINT32_C(0x40000000):0)|(carry<<29)|(overflow<<28);
        printf("%08" PRIx32 " %08" PRIx32 "\n",result,psr);
    }
    return !feof(stdin);
}
