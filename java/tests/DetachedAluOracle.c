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
        else if(!strcmp(op,"rrx")){
            result=(carry<<31)|(a>>1);
            carry=a&1;
        }else if((op[0]=='l'&&op[1]=='s')||(op[0]=='a'&&op[1]=='s')||!strcmp(op,"ror")){
            const unsigned n=(op[3]=='i')?(op[2]=='l'?0:32):(b&255);
            const unsigned top=a>>31;
            result=a;
            if(n){
                if(!strcmp(op,"ror")){
                    const unsigned rot=n%32;
                    if(rot)result=(a>>rot)|(a<<(32-rot));
                    carry=result>>31;
                }else if(op[2]=='l'){
                    carry=n<=32?(a>>(32-n))&1:0;
                    result=n<32?a<<n:0;
                }else if(op[0]=='a'){
                    carry=n>=32?top:(a>>(n-1))&1;
                    result=n>=32?(top?UINT32_MAX:0):
                        (a>>n)|(top?(UINT32_MAX<<(32-n)):0);
                }else{
                    carry=n<=32?(a>>(n-1))&1:0;
                    result=n<32?a>>n:0;
                }
            }
        }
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
