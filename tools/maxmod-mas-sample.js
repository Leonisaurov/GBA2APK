"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,hex=x=>"0x"+x.toString(16);
function sampleDescriptors(rom,dir){
    const records=new Map(),b=p=>rom.readUInt8(p),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    for(const [body,{instruments,samples}] of dir.entries){
        const p=body-ROM,table=body+276+4*instruments.length,
            firstPattern=w(p+276+4*(instruments.length+samples.length));
        for(const [index,off] of samples.entries()){
            const next=samples[index+1]??firstPattern,at=p+off;
            // mmutil's MSL-referenced sample descriptor is exactly 12 bytes.
            // Inline samples (0xffff) require a separate extent/format proof;
            // this resource does not expose PCM or an MSL-global address.
            if((at&3)||next-off!==12||h(at+10)===0xffff)continue;
            const volume=b(at),pan=b(at+1),frequencyQuarter=h(at+2);
            if(volume>64||!frequencyQuarter)continue;
            const addr=body+off;
            if(records.has(addr)||records.size===512)return new Map();
            records.set(addr,{body,table,index,volume,pan,frequencyQuarter});
        }
    }
    return records;
}
function prepare(rom,dir,banks){
    const sites=new Map();
    if(!dir?.sampleFunctions?.size)return {sites};
    const records=sampleDescriptors(rom,dir),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    if(!records.size)return {sites};
    const forms=[
        {pre:[0x7d71,0x4680,0x2900,0xd00d,0x0020],post:[0x8841,0x4642,0x0020,0x0089],fields:[[4,"frequencyQuarter",1]]},
        {pre:[0x7d71,0x2900,0xd009,0x0020],post:[0x7803,0x73ab,0x7843,0x061a,0xd501,0x005b,0x70ab],
            fields:[[4,"volume",3],[8,"pan",3]]},
    ];
    const roles=["volume","pan","frequencyQuarter"];
    for(const bank of banks){
        const {source,dest,bytes}=bank,p=source-ROM;
        if((source|dest)&3||p<0xc0||!Number.isInteger(bytes)||p+bytes>rom.length||
            dest<0x03000000||dest+bytes>0x03007ffc)continue;
        const by=new Map((bank.instructions??[]).map(x=>[x.offset,x]));
        const thumb16=(at,op)=>by.get(at)?.thumb&&by.get(at).width===2&&h(p+at)===op;
        const arm32=(at,op)=>by.get(at)?.thumb===false&&by.get(at).width===4&&w(p+at)===op;
        for(const [off,ins] of by){
            if(!ins.thumb||ins.width!==4||off<10||(off&1)||off+18>bytes)continue;
            const blHi=h(p+off),blLo=h(p+off+2);
            if((blHi&0xf800)!==0xf000||(blLo&0xf800)!==0xf800)continue;
            const veneer=off+4+((blHi<<21)>>9)+2*(blLo&2047);
            if(veneer<0||(veneer&3)||veneer+16>bytes||!thumb16(veneer,0x4778)||
                !arm32(veneer+4,0xe59fc000)||!arm32(veneer+8,0xe12fff1c))continue;
            const target=w(p+veneer+12);
            if(!(target&1)||!dir.sampleFunctions.has(target-1))continue;
            for(const f of forms){
                if(!f.pre.every((op,i)=>thumb16(off-2*f.pre.length+2*i,op))||
                    !f.post.every((op,i)=>thumb16(off+4+2*i,op)))continue;
                const ret=hex(dest+off+5);
                for(const [delta,role,rd] of f.fields){
                    const call=`NativeMaxmodSample.field(g,R[0],R[1],R[4],${ret},${roles.indexOf(role)})`;
                    sites.set(`${source}:${dest}:${off+delta}`,{guard:`${call}>=0`,assignment:`R[${rd}]=${call};`});
                }
            }
            if(sites.size>32)return {sites:new Map()};
        }
    }
    return {sites,records,owner:dir.owner};
}
function emit(dir,plan){
    if(!plan?.sites.size)return;
    const {records,owner}=plan,out=["package com.gba2apk.game;","final class NativeMaxmodSample {"];
    out.push("static int field(Game g,int address,int index,int player,int ret,int role){",
        "if(!Program.NO_CARTRIDGE||g.R[14]!=ret||(player&3)!=0||"+
        "!((player>=0x02000000&&player<=0x0203ffe8)||(player>=0x03000000&&player<=0x03007fe8)))return -1;",
        `if(g.rw(${hex(owner.bankSlot)})!=${hex(owner.bankAddress)}||g.rw(${hex(owner.bankCountSlot)})!=${owner.moduleCount})return -1;`,
        "int body=g.rw(player+20),table=g.rw(player+12),record=-1;switch(address){");
    for(const [address,r] of records){
        const value=(r.frequencyQuarter<<16)|(r.pan<<8)|r.volume;
        out.push(`case ${hex(address)}:if(body==${hex(r.body)}&&table==${hex(r.table)}&&index==${4*r.index})record=0x${(value>>>0).toString(16)};break;`);
    }
    out.push("default:return -1;}",
        "return record==-1?-1:role==0?(record&255):role==1?(record>>>8)&255:role==2?record>>>16:-1;}}");
    fs.writeFileSync(path.join(dir,"NativeMaxmodSample.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
