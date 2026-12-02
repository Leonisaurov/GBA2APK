"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,hex=x=>"0x"+(x>>>0).toString(16),LIMIT=0x400000;
const PCM_HEADERS=[0xe51a000c,0xe0670600,0xe1510000,0x81a01000,0x8a000001];
const PCM_LOOP=[0xe3590d5e,0xb8bd0401,0xb0877600,0xe8bd1810,0xe51a100c,0xe1a01601,0xe1510007,0xca000010,
    0xe51a1008,0xe3510000,0x4a000003,0xe0477601,0xe3540000,0xda00000a,0xeaffff53];
const FETCH=[
    0xe92d1810,0xe3530000,0x0a00004c,0xe3590d5e,0xaa000031,0xe92d1ff8,null,0xe08aa627,0xe3caa003,
    0xe2811901,0xe251190a,0x3a00000b,0xe8ba4bfc,0xe8a04bfc,0xe251190a,0x3a000007,0xe8ba4bfc,
    0xe8a04bfc,0xe251190a,0x3a000003,0xe8ba4bfc,0xe8a04bfc,0xe251190a,0x2afffff3,0xe2911801,
    0x4a00000b,0xe8ba00fc,0xe8a000fc,0xe2511906,0x3a000007,0xe8ba00fc,0xe8a000fc,0xe2511906,
    0x3a000003,0xe8ba00fc,0xe8a000fc,0xe2511906,0x2afffff3,0xe2911906,0x4a000007,0xe49a2004,
    0xe4802004,0xe2511901,0xda000003,0xe49a2004,0xe4802004,0xe2511901,0xcafffff7,0xe8bd1ff8,
    0xe1a00627,0xe92d0401,0xe1c77600,0xe2000003,null,0xe08aa000,0xe3180003,0x0a00000a,
];
const SINGLE=[0x2ec,0x508,0x510,0x52c,0x534,0x554,0x55c,0x578,0x580,0x5b8,0x5c0,0x5dc,0x5e4,
    0x600,0x608,0x64c,0x654,0x678,0x680,0x6a4,0x6ac,0x6d8,0x6e0,0x704,0x70c,0x74c,0x77c];
function ownedPcm(rom,owner){
    const w=p=>rom.readUInt32LE(p),h=p=>rom.readUInt16LE(p),b=p=>rom.readUInt8(p);
    const start=owner.bankAddress-ROM,n=owner.sampleOffsets?.length??0,max=owner.bankBytes;
    if(!n||n>1024||!Number.isInteger(max)||start<0xc0||start+max>rom.length||
        max<12+4*(n+owner.moduleCount)||h(start)!==n||h(start+2)!==owner.moduleCount)return [];
    const samples=[];
    let total=0,prev=12+4*(n+owner.moduleCount)-1;
    for(let i=0;i<n;i++){
        const o=owner.sampleOffsets[i],p=start+o,data=p+20,end=start+w(start+16+4*i);
        if(!Number.isInteger(o)||(o&3)||o<=prev||o!==w(start+12+4*i)||end>start+max||
            end<data+4||b(p+4)!==1||b(p+5)!==24||b(p+16)!==0||!h(p+18))return [];
        const length=w(p+8),loop=w(p+12),used=w(p),last=data+length+4;
        if(last>end||end-last>3||used!==length+16||loop!==0xffffffff&&(loop===0||loop>length))return [];
        for(let j=0;j<4;j++)if(b(data+length+j)!==(loop!==0xffffffff&&loop>=4?b(data+length-loop+j):128))return [];
        total+=length+4;
        if(total>LIMIT)return [];
        // mmutil aligns the next MSL entry independently of the four
        // logical interpolation bytes. Prove only canonical fill; other
        // bytes remain unreadable even though the sample body is valid.
        const aligned=end===((last+3)&~3)&&Array.from({length:end-last},(_,i)=>b(last+i)).every(x=>x===0xba);
        samples.push({data,address:ROM+data,length,loop:loop|0,rate:h(p+18),wordExtent:(aligned?end:last)-data});prev=o;
    }
    return samples;
}
// A high-level sound-effect request uses its own direct sample ID,
// independent of the tracker instrument/sample owner. Match the guarded
// request entry, exact MSL container lookup, and published pitch read.
function soundEffectSites(rom,owner){
    const find=require("./halfword-candidates"),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),sites=new Map();
    const eq=(p,...ops)=>p>=0xc0&&p+2*ops.length<=rom.length&&ops.every((op,i)=>h(p+2*i)===op);
    const literal=(p,r)=>{
        const op=h(p),q=((p+4)&~3)+4*(op&255);
        return (op>>>8)===(0x48|r)&&q>=0xc0&&q+4<=rom.length?w(q):null;
    };
    for(const p of find(rom,0xffff,0x6852,0x15c,rom.length-24)){
        const e=p-156;
        if(!eq(e,0x6803,0xb5f0,0x46d6,0x4646,0x464f,0x469a)||
            literal(e+12,3)!==owner.bankSlot+4||!eq(e+14,0x681b,0xb5c0,0x0006,0x2000,0x459a,0xd25c)||
            literal(p-16,2)!==owner.bankSlot||
            !eq(p-14,0x6814,0x4652,0x0412,0x0c12,0x3202,0x0092,0x18a2,0x6852,0x18a2,
                0x0014,0x3414,0x601c,0x88b4,0x8a52,0x4362,0x1212,0x60da,0x2200,0x605a))continue;
        const id="NativeMaxmodPcm.effectId(g,R[6],R[10])";
        sites.set(ROM+p,{guard:`${id}>=0&&R[4]==${hex(owner.bankAddress)}&&R[2]==R[4]+8+4*R[10]`,
            assignment:`R[2]=NativeMaxmodPcm.effectOffset(${id});`});
        sites.set(ROM+p+12,{guard:`${id}>=0&&R[2]==${hex(owner.bankAddress)}+NativeMaxmodPcm.effectOffset(${id})`,
            assignment:`R[2]=NativeMaxmodPcm.effectRate(${id});`});
        if(sites.size>8)return new Map();
    }
    return sites;
}
function prepare(rom,owners,banks){
    const sites=new Map();
    if(owners?.length!==1)return {sites};
    const owner=owners[0],samples=ownedPcm(rom,owner),w=p=>rom.readUInt32LE(p),scratchSizes=new Set();
    if(!samples.length)return {sites};
    for(const bank of banks){
        const {source,dest,bytes}=bank,s=source-ROM;
        if((source|dest)&3||s<0xc0||!Number.isInteger(bytes)||s+bytes>rom.length||
            dest<0x03000000||dest+bytes>0x03007ffc)continue;
        const arm=new Set((bank.instructions??[]).filter(x=>!x.thumb&&x.width===4).map(x=>x.offset));
        for(const off of arm){
            if((off&3)||off<0||off+0x784>bytes||w(s+off)!==0xe3500000)continue;
            const eq=(at,ops)=>ops.every((op,i)=>{
                const k=off+at+i*4;
                if(!arm.has(k))return false;
                const v=w(s+k);
                return op===null?((v&0xfffff000)>>>0===(i===6?0xe59f0000:0xe59fa000)):v===op;
            });
            if(!eq(0,[0xe3500000,0x012fff1e,0xe92d4ff0,0xe92d0001,0xe200a007,0xe1a021a0])||
                !eq(0x70,[0xe3a0b000,0xe59ca000,0xe35a0000,0x4a0000cd,0xe59c900c,0xe3590000,0x0a0000ca])||
                !eq(0xf0,PCM_HEADERS)||!eq(0x348,PCM_LOOP)||!eq(0x208,FETCH))continue;
            const pool=off+0x220+8+(w(s+off+0x220)&4095);
            if(pool+4>bytes)continue;
            const scratch=w(s+pool);
            if((scratch&3)||scratch<0x03000000||scratch+392>0x03008000||
                SINGLE.some(d=>{
                    const at=off+d;
                    return !arm.has(at)||!arm.has(at+4)||(w(s+at)&0xffff0fff)>>>0!==0xe7da0627||w(s+at+4)!==0xe0877009;
                }))continue;
            const put=(n,guard,assignment)=>sites.set(`${source}:${dest}:${off+n}`,{guard,assignment});
            const metadata="NativeMaxmodPcm.headerIndex(g,R[10],R[12])";
            for(const [delta,rd,kind] of [[0xf0,0,"length"],[0x358,1,"length"],[0x368,1,"loop"]])
                put(delta,`${metadata}>=0`,`R[${rd}]=NativeMaxmodPcm.${kind}(${metadata});`);
            const fetches=[[0x238,0x4bfc],[0x248,0x4bfc],[0x258,0x4bfc],[0x270,0xfc],[0x280,0xfc],[0x290,0xfc],
                [0x2a8,4],[0x2b8,4]];
            for(const [delta,mask] of fetches){
                const regs=Array.from({length:15},(_,i)=>i).filter(i=>mask&(1<<i)),n=regs.length*4;
                const index=`NativeMaxmodPcm.fetchIndex(g,R[10],R[12],R[13],R[0],${hex(scratch)},${n})`;
                put(delta,`${index}>=0`,`int _sample=${index};int _src=R[10];`+
                    regs.map((reg,i)=>`R[${reg}]=NativeMaxmodPcm.word(_sample,_src+${i*4});`).join("")+`R[10]+=${n};`);
            }
            // End-of-voice producer redirects to exactly one neutral U8
            // word inside the copied bank, immediately before the mixer.
            // Do not materialize or expose that pool or following opcodes.
            if(off>=4&&!arm.has(off-4)&&w(s+off-4)===128&&
                arm.has(off+0x38c)&&(w(s+off+0x38c)>>>12)===0xe59fa&&
                eq(0x384,[0xe3a01102,0xe58c1000,w(s+off+0x38c),0xe3a09000,0xe3a07000,
                    0xe1b03004,0xda000002,0xe3a04000,0xe3a01000,0xeaffff96])){
                const pool=off+0x38c+8+(w(s+off+0x38c)&4095),ptr=dest+off-4;
                if(pool+4<=bytes&&!arm.has(pool)&&w(s+pool)===ptr){
                    const metadata=sites.get(`${source}:${dest}:${off+0x2a8}`),
                        silent=`R[1]==0x4000&&R[4]==0&&R[7]==0&&R[9]==0&&R[10]==${hex(ptr)}&&R[0]==${hex(scratch)}&&`+
                        "NativeMaxmodPcm.neutralWord(g,R[10],R[12],R[13])";
                    put(0x2a8,`(${silent})||(${metadata.guard})`,
                        `if(${silent}){R[2]=0x80;R[10]+=4;}else{ ${metadata.assignment} }`);

                    // Maxmod's neutral atom has no PCM envelope. The
                    // linked mixer nevertheless enters its ordinary two
                    // comparisons. Project only their observable NZCV:
                    // SHIFT is non-S, CMP operands are compared with 0;
                    // both loaded forms are negative nonzero, so -1 is
                    // comparator-equivalent even after LSL#12. Each R1
                    // dies at the next LDR or the proved reset MOV. Keep
                    // instruction/cycle accounting and all branches.
                    if(off>=20&&eq(-20,[0xe92d4001,w(s+off-16),0xe8bd4001,0xe12fff1e])&&
                        (w(s+off-16)>>>24)===0xeb&&(w(s+off-16)<<12)<0){
                        const end=`R[0]==0&&R[3]==0&&R[4]==0&&R[7]==0&&R[9]==0&&R[10]==${hex(ptr)}&&`+
                            "NativeMaxmodPcm.neutralEnd(g,R[12])";
                        for(const delta of [0x358,0x368]){
                            const normal=sites.get(`${source}:${dest}:${off+delta}`);
                            put(delta,`(${end})||(${normal.guard})`,
                                `if(${end}){R[1]=-1;}else{ ${normal.assignment} }`);
                        }
                    }
                }
            }
            for(const delta of SINGLE){
                const rd=w(s+off+delta)>>>12&15;
                const index="NativeMaxmodPcm.directIndex(g,R[10],R[13],R[7]>>>12,R[9])";
                put(delta,`${index}>=0`,`R[${rd}]=NativeMaxmodPcm.read(${index},R[7]>>>12);`);
            }
            scratchSizes.add(scratch);
            if(sites.size>128)return {sites:new Map()};
        }
    }
    return {sites,samples,owner,scratchSizes,thumbSites:soundEffectSites(rom,owner)};
}
const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function encode(rom,from,to){
    let str="";
    const b=p=>p<to?rom.readUInt8(p):0;
    for(let p=from;p<to;p+=3){
        const x=b(p)<<16|b(p+1)<<8|b(p+2);
        str+=alphabet[x>>>18]+alphabet[x>>>12&63]+alphabet[x>>>6&63]+alphabet[x&63];
    }
    return str;
}
function emit(dir,rom,plan){
    if(!plan?.sites.size&&!plan?.thumbSites?.size)return;
    const {samples,owner}=plan,out=["package com.gba2apk.game;","final class NativeMaxmodPcm {"];
    out.push(`private static final int[] B={${samples.map(s=>hex(s.address)).join(",")}};`,
        `private static final int[] N={${samples.map(s=>s.length).join(",")}};`,
        `private static final int[] L={${samples.map(s=>s.loop).join(",")}};`,
        `private static final int[] P={${samples.map(s=>s.wordExtent).join(",")}};`,
        "private static final String[][] D={");
    for(const s of samples){
        const chunk=[];
        for(let i=0;i<s.length+4;i+=3072)
            chunk.push(`"${encode(rom,s.data+i,s.data+Math.min(i+3072,s.length+4))}"`);
        out.push("{"+chunk.join(",")+"},");
    }
    out.push("};",
        "static int length(int i){return N[i];} static int loop(int i){return L[i];}",
        "private static boolean ram(int p,int n){return (p&3)==0&&(p>=0x02000000&&p<=0x02040000-n||p>=0x03000000&&p<=0x03008000-n);}",
        `private static boolean bank(Game g){return Program.NO_CARTRIDGE&&g.rw(${hex(owner.bankSlot)})==${hex(owner.bankAddress)}&&`+
        `g.rw(${hex(owner.bankSlot+4)})==${samples.length}&&g.rw(${hex(owner.bankCountSlot)})==${owner.moduleCount};}`,
        "static int headerIndex(Game g,int source,int channel){",
        "if(!ram(channel,16)||source<0x08000000||g.rw(channel)!=source||!bank(g))return -1;",
        "return java.util.Arrays.binarySearch(B,source);}",
        "static int directIndex(Game g,int source,int sp,int phase,int rate){",
        "if(rate<6016||source<0x08000000||!ram(sp,12))return -1;",
        "int i=headerIndex(g,source,g.rw(sp+8));return i>=0&&phase>=0&&phase<N[i]+4?i:-1;}",
        "static boolean neutralEnd(Game g,int channel){return (g.CPSR&0x80)!=0&&ram(channel,16)&&g.rw(channel)==0x80000000;}",
        "static boolean neutralWord(Game g,int pointer,int channel,int sp){",
        "return ram(channel,16)&&ram(sp,40)&&g.rw(sp+16)==0&&g.rw(sp+24)==0&&",
        "    g.rw(sp+28)==pointer&&g.rw(sp+36)==channel&&g.rw(channel)==0x80000000;}",
        "static int fetchIndex(Game g,int source,int channel,int sp,int dest,int scratch,int n){",
        "if((source&3)!=0||source<0x08000000||!ram(sp,40)||g.rw(sp+36)!=channel)return -1;",
        "int base=g.rw(sp+28),i=headerIndex(g,base,channel),start=(base+(g.rw(sp+16)>>>12))&~3;",
        "int relative=source-base,advance=source-start;",
        "boolean fits=i>=0&&relative>=0&&(relative<=N[i]+4-n||n==4&&relative<N[i]+4&&relative<=P[i]-4);",
        "return fits&&advance>=0&&advance<=392-n&&dest==scratch+advance?i:-1;}",
        "private static int digit(int c){return c>='a'?c-'a'+26:c>='A'?c-'A':c>='0'?c-'0'+52:c=='+'?62:63;}",
        "static int read(int i,int k){String z=D[i][k/3072];int p=k%3072,j=(p/3)<<2;",
        "int v=digit(z.charAt(j))<<18|digit(z.charAt(j+1))<<12|digit(z.charAt(j+2))<<6|digit(z.charAt(j+3));",
        "return (v>>>(16-8*(p%3)))&255;}",
        "private static int wordByte(int i,int k){if(k>=N[i]+4&&k<P[i])return 0xba;return read(i,k);}",
        "static int word(int i,int a){int k=a-B[i];return wordByte(i,k)|wordByte(i,k+1)<<8|wordByte(i,k+2)<<16|wordByte(i,k+3)<<24;}}");
    if(plan.thumbSites?.size){
        const closing=out.pop();out.push(closing.slice(0,-1),
            `private static final int[] RATE={${samples.map(s=>s.rate).join(",")}};`,
            "static int effectId(Game g,int request,int liveId){return ram(request,12)&&liveId>=0&&liveId<B.length&&g.rw(request)==liveId&&bank(g)?liveId:-1;}",
            `static int effectOffset(int i){return B[i]-${hex(owner.bankAddress+20)};}`,
            "static int effectRate(int i){return RATE[i];}}");
    }
    fs.writeFileSync(path.join(dir,"NativeMaxmodPcm.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
