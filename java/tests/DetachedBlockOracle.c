/* ARM7TDMI ARM DDI 0210C, §4 block data transfer, and Thumb formats
 * 14/15. For ARM7TDMI empty lists, GBATEK and the NanoBoyAdvance
 * ARM_BlockDataTransfer handler describe one PC transfer with a 64-byte
 * base adjustment (when writeback is enabled), in each direction.
 * Inputs describe test cases rather than decoding the recompiled opcode. */
#include <stdint.h>
#include <stdio.h>
#include <inttypes.h>
#include <string.h>
#define RAM UINT32_C(0x02001000)
int main(void){
    uint32_t key,mask;unsigned ld,wb,rn,offset,empty,cond,z;char mode[3];
    while(scanf("%" SCNx32 " %2s %u %u %u %" SCNx32 " %u %u %u %u",
                 &key,mode,&ld,&wb,&rn,&mask,&offset,&empty,&cond,&z)==10){
        uint32_t r[16],words[48];
        const unsigned thumb=key&1;
        const uint32_t address=key&~UINT32_C(1);
        for(unsigned i=0;i<16;i++)r[i]=UINT32_C(0x89ab0000)+0x105*i;
        for(unsigned i=0;i<48;i++)words[i]=UINT32_C(0x08a00101)+i*0xa5;
        const uint32_t base=RAM+96+offset;
        r[rn]=base;
        r[15]=address+(thumb?2:4);
        unsigned n=0,ordered[16];
        for(unsigned i=0;i<16;i++)if(mask&(1u<<i))ordered[n++]=i;
        if(empty){ordered[0]=15;n=1;}
        const unsigned distance=empty?64:4*n;
        uint32_t first=base,next=base;
        if(mode[0]=='i'){if(mode[1]=='b')first+=4;next+=distance;}
        else{first-=distance;next-=distance;if(mode[1]=='a')first+=4;}
        unsigned slot=(first-RAM)/4,accesses=0;
        uint32_t addresses[16],values[16];
        const unsigned execute=cond==14||(cond==0&&z)||(cond==1&&!z);
        if(execute)for(unsigned i=0;i<n;i++,slot++){
            const unsigned which=ordered[i];
            if(ld)r[which]=which==15?words[slot]&~(thumb?1u:3u):words[slot];
            // Empty Thumb STM stores the pipelined PC plus one halfword.
            // mGBA 0.10.5 src/gba/memory.c: STM_LOOP empty-mask case.
            else if(which==15)words[slot]=address+(thumb?6:12);
            else words[slot]=(which==rn&&wb&&i!=0)?next:r[which];
            addresses[accesses]=RAM+4*slot;
            values[accesses++]=words[slot];
        }
        if(execute&&wb&&(!ld||!(mask&(1u<<rn))))r[rn]=next;
        printf("%" PRIx32,key);
        for(unsigned i=0;i<16;i++)printf(" %08" PRIx32,r[i]);
        printf(" %08x",0x1f|(thumb?32:0)|(z?0x40000000:0));
        for(unsigned i=0;i<48;i++)printf(" %08" PRIx32,words[i]);
        printf(" |");
        for(unsigned i=0;i<accesses;i++)printf(" %c:%08" PRIx32 ":%08" PRIx32,ld?'r':'w',addresses[i],values[i]);
        putchar('\n');
    }
    return !feof(stdin);
}
