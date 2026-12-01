"use strict";

const BASE=0x08000000,LIMIT=0x02000000,STRIDE=256;
// GBFS_FILE.magic's four little-endian words, not the GBFS_SPACE marker.
// https://github.com/devkitPro/gba-tools/blob/master/src/gbfs.h
const MAGIC=[0x456e6950,0x74686769,0x53464247,0x0a1a0a0d];
const LITERAL=0xffff;
const CORRIDOR=[
    0xb570,0xb084,0x466c,0x0022,LITERAL,0xcb23,0xc223,0x2080,
    0x21a0,0x781b,0x0500,0x7013,0x0509,LITERAL,0xe003,0x3001,
    0x30ff,0x4288,0xd00f,0x6803,0x4293,0xd1f8,0x6845,0x6823,
    0x429d,0xd1f4,0x6885,0x6863,0x429d,0xd1f0,0x68c5,0x68a3,
    0x429d,0xd1ec,0xe000,0x2000,0xb004,0xbc70,0xbc02,0x4708,
];
const hex=x=>"0x"+(x>>>0).toString(16);
function classicGbfsLookup(rom){
    const sites=new Map(),plans=[],size=rom.length,result={sites,plans};
    // Exact ordinary Game Pak file geometry. Irregular/special cart layouts
    // are not addressed, nor is GBFS on writable flashcarts or save media.
    if(![4,8,16,32].some(n=>size===n*0x100000))return result;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p);
    const fit=(p,n)=>p>=0&&p<=size-n;
    const literal=(p,reg)=>{
        const x=h(p);
        return x>>>8===0x48+reg?((p+4)&~3)+4*(x&255):-1;
    };
    const candidates=rom.matchHalfwords?
        rom.matchHalfwords(0xffff,CORRIDOR[0],0xc0,size-1):
        (function*(){for(let p=0xc0;p+2<=size;p+=2)if(h(p)===CORRIDOR[0])yield p;})();
    let archive;
    const scan=()=>{
        for(let p=0;p<size;p+=STRIDE){
            if(!MAGIC.every((m,j)=>w(p+4*j)===m))continue;
            // The original scanner stops at *the first* exact magic. If
            // malformed, refuse to translate rather than accept a later one.
            if(!fit(p,32))return null;
            const length=w(p+16),dir=h(p+20),count=h(p+22),end=dir+count*32;
            if(dir<32||(dir&3)||end>length||!fit(p,length)||w(p+24)||w(p+28))return null;
            const spans=[],names=new Set();
            for(let i=0;i<count;i++){
                const q=p+dir+i*32,bytes=[];
                let padded=false;
                for(let j=0;j<24;j++){
                    const ch=b(q+j);
                    if(!ch)padded=true;
                    else if(padded||ch<0x20||ch>0x7e)return null;
                    else bytes.push(ch);
                }
                const name=String.fromCharCode(...bytes),n=w(q+24),start=w(q+28);
                if(!name||names.has(name)||start<end||(start&3)||start>length||n>length-start)return null;
                names.add(name);
                if(n)spans.push([start,start+n]);
            }
            spans.sort((a,b)=>a[0]-b[0]);
            if(spans.some((s,i)=>i&&s[0]<spans[i-1][1]))return null;
            return {winner:p,archiveBytes:length,members:count};
        }
        // Address-derived unmapped Game Pak halfwords are successive; their
        // combined first word can never equal MAGIC[0]. The normal decoder
        // wraps at 32 MiB, not at the installed file size.
        return {winner:null,archiveBytes:0,members:0};
    };
    const select=archive=>archive.winner??LIMIT-STRIDE;
    for(const p of candidates){
        const stop=p+2*CORRIDOR.length;
        if(!fit(p,2*CORRIDOR.length)||!CORRIDOR.every((op,j)=>op===LITERAL||h(p+2*j)===op))continue;
        const tailRef=literal(p+8,3),headRef=literal(p+26,2);
        if(tailRef<stop||headRef<stop||!fit(tailRef,4)||!fit(headRef,4)||w(headRef)!==MAGIC[0])continue;
        const tail=w(tailRef)-BASE;
        if(tail<0xc0||(tail&3)||!fit(tail,13)||(tail<stop&&tail+13>p)||
           !MAGIC.slice(1).every((m,j)=>w(tail+4*j)===m)||b(tail+12)!==0)continue;
        if(archive===undefined)archive=scan();
        if(archive===null)break;
        const selected=select(archive),addr=BASE+selected,stack=
            "R[4]==R[13]&&(R[4]&3)==0&&((R[4]>=0x02000000&&R[4]<=0x0203fff0)||(R[4]>=0x03000000&&R[4]<=0x03007ff0))";
        const staticCart=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}`;
        const magicStack=`${stack}&&g.rw(R[4])==${hex(MAGIC[1])}&&g.rw(R[4]+4)==${hex(MAGIC[2])}&&g.rw(R[4]+8)==${hex(MAGIC[3])}&&g.rb(R[4]+12)==0`;
        const liveScan=`${staticCart}&&R[1]==0x0a000000&&R[2]==${hex(MAGIC[0])}&&${magicStack}`;
        const read=p+38,first=selected<size?w(selected):
            ((((addr+2)>>>1)&65535)*65536+((addr>>>1)&65535))>>>0;
        if(archive.winner===null&&first===MAGIC[0])continue;
        const known=[
            [p+10,`${staticCart}&&R[3]==${hex(BASE+tail)}&&${stack}&&R[2]==R[4]`,
                `R[0]=${hex(MAGIC[1])};R[1]=${hex(MAGIC[2])};R[5]=${hex(MAGIC[3])};R[3]+=12;`],
            [p+18,`${staticCart}&&R[3]==${hex(BASE+tail+12)}&&${stack}&&R[2]==R[4]+12`,"R[3]=0;"],
            // At the original first read, fast-forward only the proven
            // immutable losing prefix. Keep the actual winning/final load,
            // compare, flags, stack and epilogue; this is not cycle-exact.
            [read,`${liveScan}&&R[0]==0x08000000&&R[3]==0`,`R[0]=${hex(addr)};R[3]=${hex(first)};`],
        ];
        if(archive.winner!==null){
            for(const [rel,i] of [[44,1],[52,2],[60,3]]){
                known.push([p+rel,`${liveScan}&&R[0]==${hex(addr)}&&R[3]==${hex(MAGIC[i-1])}`,
                    `R[5]=${hex(MAGIC[i])};`]);
            }
        }
        if(known.some(([q])=>sites.has(BASE+q)))continue;
        for(const [q,guard,assignment] of known)sites.set(BASE+q,{guard,assignment});
        plans.push({entry:BASE+p,archive:archive.winner===null?null:addr,archiveBytes:archive.archiveBytes,members:archive.members});
        if(plans.length>=32)break;
    }
    return result;
}
module.exports={classicGbfsLookup};
