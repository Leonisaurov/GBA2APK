"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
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
            const volume=b(at),pan=b(at+1),frequencyQuarter=h(at+2),
                extra={vibRate:h(at+8),vibDepth:b(at+5),vibSpeed:b(at+6),globalVolume:b(at+7),externalId:h(at+10)};
            if(volume>64||!frequencyQuarter)continue;
            const addr=body+off;
            if(records.has(addr)||records.size===512)return new Map();
            records.set(addr,{body,table,index,volume,pan,frequencyQuarter,extra});
        }
    }
    return records;
}
function updaterSites(rom,dir){
    const sites=new Map(),h=p=>rom.readUInt16LE(p);
    const call=p=>{
        if(p<0xc0||p+4>rom.length)return null;
        const hi=h(p),lo=h(p+2);
        return (hi&0xf800)===0xf000&&(lo&0xf800)===0xf800?ROM+p+4+((hi<<21)>>9)+2*(lo&2047):null;
    };
    const matches=(p,ops)=>p>=0xc0&&p+2*ops.length<=rom.length&&ops.every((op,i)=>
        typeof op==="number"?h(p+2*i)===op:(h(p+2*i)&0xff00)===op.h);
    const litReg=h=>({h});
    const forms=[
        {before:[0xb5f0,0x46c6,0xb500,0x0006,0x000f,0x4698,0x9d06,0x2a00,0xd027,0x7d51,0x0028],
            after:[0x4643,0x8841,0x79da,0x0028,litReg(0x4b00)],
            projected:[[6,1,2]],player:5,channel:2},
        {before:[0x7d61,0x465f,0x2900,0xd043,0x0030],
            after:[0x8902,0x2a00,0xd01a,0x89a3,0x189b,0x2280,0x0212,0x4293,0xdd00,0x0013,0x81a3,
                0x7942,0x4353,0x89e1,0x7982,0x1852], projected:[[4,2,3],[26,2,4],[32,2,5]]},
        {before:[0x7d61,0x4393,0x75e3,0x2900,0xd014,0x0030],
            after:[litReg(0x4a00),0x8943,0x3018,0x4293,0xd007,litReg(0x4a00),0x3302,0x6810,0x009b,0x18c3,
                0x685b,0x18c0,0x3014,0x6038], projected:[[6,3,7]], external:true},
        {before:[0xe7b0,0x0030],
            after:[0x7e33,0x4681,0x4698,0x075b,0xd546,0x8843,0x0a2d,0x009b,0x435d,litReg(0x4b00),
                0x781b,0x0a2d,0x2b00,0xd103,litReg(0x4b00),0x681b], projected:[[14,3,2]], alias:true},
    ];
    const a=dir.owner.bankAddress-ROM,n=a>=0xc0&&a+4<=rom.length?rom.readUInt16LE(a):0;
    const validExternal=n>0&&n<=1024-dir.owner.moduleCount&&rom.readUInt16LE(a+2)===dir.owner.moduleCount;
    const offsets=dir.owner.sampleOffsets;
    const provedDirectory=validExternal&&Array.isArray(offsets)&&offsets.length===n&&
        Number.isInteger(dir.owner.bankBytes)&&dir.owner.bankBytes<=rom.length-a&&
        12+4*(n+dir.owner.moduleCount)<=dir.owner.bankBytes&&offsets.every((off,i)=>
            Number.isInteger(off)&&!(off&3)&&off>=12+4*(n+dir.owner.moduleCount)&&
            off<=dir.owner.bankBytes-20&&(i===0||off>offsets[i-1])&&rom.readUInt32LE(a+12+4*i)===off);
    let externalDirectory=false;
    for(const p of find(rom,0xf800,0xf000,0xc4,rom.length-6)){
        if(!dir.sampleFunctions.has(call(p)))continue;
        for(const form of forms){
            if(!matches(p-2*form.before.length,form.before)||!matches(p+4,form.after))continue;
            if(form.external){
                const pool=((p+8)&~3)+4*(h(p+4)&255);
                if(!validExternal||pool<0xc0||pool+4>rom.length||rom.readUInt32LE(pool)!==65535)continue;
            }
            for(const [d,rd,role] of form.projected){
                const fn=`NativeMaxmodSample.updater(g,R[0],R[${form.player??6}],R[${form.channel??4}],${hex((ROM+p+4)|1)},${role})`;
                sites.set(ROM+p+d,{guard:`${role===7?"R[2]==65535&&":""}${fn}>=0`,assignment:`R[${rd}]=${fn};`});
            }
            if(form.external&&provedDirectory){
                const pointerLoad=p+14,pool=((pointerLoad+4)&~3)+4*(h(pointerLoad)&255);
                if(pool>=p+4+2*form.after.length&&pool+4<=rom.length&&rom.readUInt32LE(pool)===dir.owner.bankSlot){
                    const fn=`NativeMaxmodSample.externalOffset(g,R[0],R[3],R[6],R[4],${hex((ROM+p+4)|1)})`;
                    sites.set(ROM+p+24,{guard:`R[2]==${hex(dir.owner.bankSlot)}&&${fn}>=0`,assignment:`R[3]=${fn};`});
                    externalDirectory=true;
                }
            }
            if(form.alias){
                const link=p+0x3c;
                if(dir.instrumentFunctions.has(call(link))&&matches(link-4,[0x4651,0x0030])&&
                    matches(link+4,[0x464b,0x4641,0x79da,litReg(0x4b00),0x7a1b,0x4353,0x7802,0x4353])){
                    const fn=`NativeMaxmodSample.updater(g,R[9],R[6],R[4],${hex((ROM+link+4)|1)},6)`;
                    sites.set(ROM+link+8,{guard:`R[3]==R[9]&&${fn}>=0`,assignment:`R[2]=${fn};`});
                }
            }
            if(sites.size>32)return {sites:new Map(),samples:0};
        }
    }
    return {sites,samples:validExternal?n:0,offsets:externalDirectory?offsets:[]};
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
    return {sites,records,owner:dir.owner,updater:updaterSites(rom,dir)};
}
function emit(dir,plan){
    if(!plan?.sites.size&&!plan?.updater?.sites.size)return;
    const {records,owner,updater}=plan,out=["package com.gba2apk.game;","final class NativeMaxmodSample {"];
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
        "return record==-1?-1:role==0?(record&255):role==1?(record>>>8)&255:role==2?record>>>16:-1;}");
    if(updater?.sites.size){
        out.push("private static boolean ram(int q){return (q&3)==0&&((q>=0x02000000&&q<=0x0203ffe8)||"+
            "(q>=0x03000000&&q<=0x03007fe8));}",
            "static int updater(Game g,int address,int player,int channel,int ret,int role){",
            "if(!Program.NO_CARTRIDGE||g.R[14]!=ret||!ram(player)||!ram(channel))return -1;",
            `if(g.rw(${hex(owner.bankSlot)})!=${hex(owner.bankAddress)}||g.rw(${hex(owner.bankCountSlot)})!=${owner.moduleCount})return -1;`,
            "int body=g.rw(player+20),table=g.rw(player+12),index=g.rb(channel+21)-1;switch(address){");
        for(const [addr,r] of records){
            const {vibRate,vibDepth,vibSpeed,globalVolume,externalId}=r.extra;
            const id=externalId<updater.samples?
                `(g.rw(${hex(owner.bankSlot+4)})==${updater.samples}?${externalId}:-1)`:"-1";
            out.push(`case ${hex(addr)}:if(body!=${hex(r.body)}||table!=${hex(r.table)}||index!=${r.index})return -1;`,
                `return role==2?${r.frequencyQuarter}:role==3?${vibRate}:role==4?${vibDepth}:role==5?${vibSpeed}:role==6?${globalVolume}:role==7?${id}:-1;`);
        }
        out.push("default:return -1;}}");
        if(updater.offsets?.length){
            const bodies=new Map();
            for(const r of records.values()){
                const p=bodies.get(r.body)??{table:r.table,ids:[]};
                while(p.ids.length<=r.index)p.ids.push(-1);
                p.ids[r.index]=r.extra.externalId<updater.samples?r.extra.externalId:-1;
                bodies.set(r.body,p);
            }
            out.push(`private static final int[] MSL={${updater.offsets.join(",")}};`,
                "static int externalOffset(Game g,int bank,int base,int player,int channel,int ret){",
                `if(!Program.NO_CARTRIDGE||g.R[14]!=ret||bank!=${hex(owner.bankAddress)}||!ram(player)||!ram(channel))return -1;`,
                `if(g.rw(${hex(owner.bankSlot)})!=bank||g.rw(${hex(owner.bankSlot+4)})!=${updater.samples}||g.rw(${hex(owner.bankCountSlot)})!=${owner.moduleCount})return -1;`,
                "int d=base-bank-8,slot=g.rb(channel+21)-1,body=g.rw(player+20),table=g.rw(player+12);",
                `if(d<0||(d&3)!=0||d>=${4*updater.samples}||slot<0)return -1;`,
                "int id=d>>>2;switch(body){");
            for(const [body,p] of bodies)out.push(
                `case ${hex(body)}:return table==${hex(p.table)}&&slot<${p.ids.length}&&S${body}[slot]==id?MSL[id]:-1;`);
            out.push("default:return -1;}}");
            for(const [body,p] of bodies)
                out.push(`private static final short[] S${body}={${p.ids.join(",")}};`);
        }

    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeMaxmodSample.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
