"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
const {translateARM}=require("./arm.js");
const ROM=0x08000000,IWRAM=0x03000000,VECTOR=0x03007ffc,DMA3=0x040000d4,
    hex=n=>"0x"+(n>>>0).toString(16);

function handler(rom,source,bytes,callbackTable){
    const at=source-ROM,w=p=>rom.readUInt32LE(p);
    if(at<0xc0||at+bytes>rom.length||bytes<0x40)return null;
    // Register roles of the ARM IRQ dispatch ABI: IE/IF, saved SPSR,
    // original argument registers and LR.
    const enter=[0xe3a03301,0xe2833c02,0xe5932000,0xe1d310b8,0xe14f0000,0xe92d400f];
    if(!enter.every((v,i)=>w(at+4*i)===v))return null;
    const pool=new Map(),branches=[];
    let end=0,calls=0;
    for(let p=at;p+4<=Math.min(at+bytes,at+0x200);p+=4){
        const op=w(p);
        if(translateARM(op,ROM+p)===null)return null;
        if(op===0xe12fff1e){
            if(p-at<0x40||w(p-16)!==0xe8bd400f||w(p-4)!==0xe169f000)return null;
            end=p+4;break;
        }
        if((op&0x0e000000)===0x0a000000){
            if(op&0x01000000)return null;
            branches.push(p+8+4*((op<<8)>>8));
        }else if((op&0x0ffffff0)===0x012fff10){
            if(op!==0xe12fff10||p<at+8||w(p-8)!==0xe92d4000||w(p-4)!==0xe28fe000)
                return null;
            calls++;
        }else if((op&0x0f7f0000)===0x051f0000){
            if((op>>>12&15)===15)return null;
            const slot=p+8+((op&0x800000)?1:-1)*(op&4095);
            if((slot&3)||slot<at||slot+4>at+bytes)return null;
            const value=w(slot);
            if(value<IWRAM||value>=VECTOR||(value&3))return null;
            pool.set(slot,value);
        }
    }
    if(!end||calls!==1||pool.size!==2||!Array.from(pool.values()).includes(callbackTable)||
       branches.some(t=>t<at||t>=end)||Array.from(pool.keys()).some(p=>p<end||p>=end+16))
        return null;
    return {bytes,codeBytes:end-at,offsets:Array.from(pool.keys(),p=>p-at),values:Array.from(pool.values())};
}

exports.inspect=function(rom,p){
    const h=a=>rom.readUInt16LE(a),w=a=>rom.readUInt32LE(a);
    if(p<0xc0+28||p+8>rom.length||
       ![0x6005,0x6044].every((v,i)=>h(p-6+2*i)===v)||
       ![0x6081,0x6880].every((v,i)=>h(p+2*i)===v)||h(p+6)!==0x6004)return null;
    const literal=(at,rd)=>{
        const op=h(at);
        if((op&0xff00)!==(0x4800|(rd<<8)))return null;
        const slot=((at+4)&~3)+(op&255)*4;
        return slot>=p+8&&slot+4<=rom.length?w(slot):null;
    };
    const source=literal(p-28,5),dest=literal(p-26,4),catalog=literal(p-24,3),callbacks=literal(p-22,2),
        dma=literal(p-8,0),control=literal(p-2,1),vector=literal(p+4,0),bytes=(control&65535)*4;
    if(source===null||dest===null||catalog===null||callbacks===null||dma!==DMA3||vector!==VECTOR||
       (control>>>16)!==0x8400||bytes<0x40||bytes>0x2000||((source|dest|catalog|callbacks)&3)||
       dest<IWRAM||dest+bytes>VECTOR||callbacks<IWRAM||callbacks+56>dest||
       catalog<ROM+0xc0||catalog+56>ROM+rom.length||
       ![0x210d,0xcb01,0xc201,0x3901,0x2900,0xdafa].every((v,i)=>h(p-20+i*2)===v))return null;
    const proof=handler(rom,source,bytes,callbacks);
    if(!proof)return null;
    const targets=Array.from({length:14},(_,i)=>w(catalog-ROM+4*i));
    const inside=(address,length)=>address>=ROM+0xc0&&address+length<=ROM+rom.length;
    const callbackTargets=targets.every(t=>(t&1)&&inside(t-1,2)&&
        !(t-1>=catalog&&t-1<catalog+56)&&!(t-1>=source&&t-1<source+proof.codeBytes))?[...new Set(targets)]:[];
    return Object.assign(proof,{source,dest,control,site:ROM+p,callbackTargets});
};

exports.prepare=function(rom){
    const records=[],sites=new Map(),relocs=[];
    if(rom.length<0x120)return {records,sites,relocs};
    for(const p of find(rom,0xffff,0x6081,0xdc,rom.length-7)){
        const plan=exports.inspect(rom,p);
        if(!plan)continue;
        if(records.length||sites.has(plan.site))return {records:[],sites:new Map(),relocs:[]};
        records.push(plan);
        sites.set(plan.site,`if(R[0]==${hex(DMA3)}&&R[1]==${hex(plan.control)})NativeIrqBoot.arm0(g); g.ww(R[0]+8,R[1]);`);
        relocs.push({rom:hex(plan.source),iwram:hex(plan.dest),len:hex(plan.codeBytes),thumb:false});
    }
    return {records,sites,relocs};
};
exports.emit=function(dir,records){
    const p=records[0];
    const java=`package com.gba2apk.game; final class NativeIrqBoot {
static void arm0(Game g){g.armIrqCodeCopy(${hex(p.source)},${hex(p.dest)},${p.bytes},
new int[]{${p.offsets.join(",")}},new int[]{${p.values.map(hex).join(",")}});}
}
`;
    fs.writeFileSync(path.join(dir,"NativeIrqBoot.java"),java,{flag:"wx"});
};
