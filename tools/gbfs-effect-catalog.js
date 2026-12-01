"use strict";

const ROM=0x08000000, ANY=0xffff,H=0xfffe;
const CATALOG_BRANCH=[
    0x6803,0x0006,H,0xd101,ANY,ANY,0x9c01,0x002a,0x0020,H,ANY,ANY,0x0020,ANY,ANY,
];
const IMPORT_PREFIX=[
    0x9c01,0x002a,0x0020,H,ANY,ANY,0x0020,0x0034,ANY,ANY,0x6873,0x3408,0x2b00,
    0xdd27,0x1e5a,0x2a08,0xd801,ANY,ANY,0x0022,H,0x4302,0x0752,0xd000,0xe0ad,
    0x360c,0x4286,0xd100,0xe0a9,0x085a,0x0007,0x4680,0x0026,0x2100,0x0010,0x469c,
    0xce0c,0x3101,0xc70c,0x4281,0xd1fa,0x4663,0x2601,0x0019,0x43b1,0x0089,
    0x4640,0x1862,0x4233,0xd001,0x6812,0x5042,0x009b,0x18e4,0xcc08,
];
const BANK_FIRST=[
    0x1e04,0xd101,ANY,ANY,0x9e01,0x002a,H,0x0030,ANY,ANY,0x0030,ANY,ANY,
    0x9b03,0x619c,ANY,ANY,H,ANY,ANY,
];
const isAsciiBank=(a,w)=>w(a+4)===0x78616d2a&&w(a+8)===0x2a646f6d;
const hex=x=>"0x"+(x>>>0).toString(16);

function gbfsEffectCatalog(rom,member){
    const plans=[],sites=new Map(),result={plans,sites};
    const bindings=member?.bindings||[];
    if(bindings.length<2)return result;
    const size=rom.length,fit=(p,n)=>p>=0&&p<=size-n,h=p=>rom.readUInt16LE(p),
        b=p=>rom.readUInt8(p),w=p=>rom.readUInt32LE(p);
    const call=p=>{
        if(!fit(p,4))return -1;
        const hi=h(p),lo=h(p+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return -1;
        return p+4+(((((hi&2047)<<11)|(lo&2047))<<10)>>9);
    };
    const match=(p,pattern,literals)=>fit(p,2*pattern.length)&&pattern.every((x,i)=>x===ANY||
        (x===H?(h(p+2*i)&0xff00)===literals[i]:h(p+2*i)===x));
    // Check the bank container/index without importing any samples or modules.
    // https://github.com/devkitPro/maxmod/blob/master/include/mm_msl.h
    // https://github.com/devkitPro/maxmod/blob/master/include/mm_mas.h
    function bank(binding){
        const a=binding.payload-ROM,n=binding.size;
        if((a&3)||!fit(a,n)||n<24||!isAsciiBank(a,w))return null;
        const samples=h(a),modules=h(a+2),count=samples+modules;
        if(!samples||!modules||count>1024||12+4*count>n)return null;
        let prev=0;
        for(let i=0;i<count;i++){
            const off=w(a+12+i*4),end=i+1<count?w(a+16+i*4):n;
            if((off&3)||off<12+4*count||off<=prev||off>n-20||end>n||end-off<20)return null;
            const bytes=w(a+off);
            if(b(a+off+4)!==(i<samples?1:0)||b(a+off+5)!==24||bytes<12||bytes>end-off-8||end-off-8-bytes>3)
                return null;
            prev=off;
        }
        return {samples,modules};
    }
    function ids(binding,marker,m){
        const a=binding.payload-ROM,len=binding.size;
        if((a&3)||(len&3)||len<16||len>4096||!fit(a,len)||w(a)!==marker)return null;
        let p=4;
        const seen=[new Set(),new Set()],list=[];
        for(let i=0;i<3;i++){
            if(p>len-4)return null;
            const count=w(a+p),type=i===0?0:1; p+=4;
            if(!count||count>(len-p)/4)return null;
            const max=i===0?m.samples:m.modules;
            for(let j=0;j<count;j++,p+=4){
                const id=w(a+p);
                if(id>=max||seen[type].has(id))return null;
                seen[type].add(id);
            }
            list.push(count);
        }
        return p===len&&seen[1].size===m.modules?list:null;
    }
    for(const entry of bindings){
        const p=(entry.ret&~1)-ROM,old=p-40,code=call(p+8);
        if(!match(p,CATALOG_BRANCH,{2:0x2b00,9:0x4900})||
           !match(old,BANK_FIRST,{6:0x4900,17:0x4900})||
           !match(code,IMPORT_PREFIX,{3:0x4900,20:0x4800})||
           [old+4,old+16,old+22,old+30,old+36,p+20,p+26,code+8,code+16,code+34].some(q=>!fit(call(q),2)))
            continue;
        const sibling=bindings.find(o=>o.ret===(ROM+old+1)&&o.archive===entry.archive&&
                o.getter===entry.getter&&o.payload!==entry.payload);
        if(!sibling)continue;
        const m=bank(sibling),marker=h(p+4)&255;
        if(!m||!marker)continue;
        const sizes=ids(entry,marker,m);
        if(!sizes||sites.has(ROM+p)||sites.has(ROM+code+20))continue;
        const immutable=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}`;
        sites.set(ROM+p,{guard:`${immutable}&&R[0]==${hex(entry.payload)}&&R[1]==${hex(entry.ret)}`,
            assignment:`R[3]=${marker};`});
        sites.set(ROM+code+20,{guard:`${immutable}&&R[6]==${hex(entry.payload)}&&R[4]==R[6]`,
            assignment:`R[3]=${sizes[0]};`});
        plans.push({site:ROM+p,countSite:ROM+code+20,marker,listCounts:sizes,
            bankSamples:m.samples,bankModules:m.modules});
    }
    return result;
}
module.exports={gbfsEffectCatalog};
