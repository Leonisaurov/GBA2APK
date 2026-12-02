"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=276,hex=x=>"0x"+x.toString(16);
function rows(rom,owner){
    const result=new Map(),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p);
    for(const {address,bytes} of owner.modules??[]){
        const p=address-ROM;
        if(!Number.isInteger(address)||!Number.isInteger(bytes)||(address&3)||
            p<0xc0||bytes<HEADER||bytes>rom.length-p)continue;
        const n=b(p+1),m=b(p+2),k=b(p+3),dirEnd=HEADER+4*(n+m+k);
        if(!k||bytes<dirEnd)continue;
        const patternDir=p+HEADER+4*(n+m),firstPattern=w(patternDir);
        // Validate the entire pattern partition before treating anything
        // before it as exclusively instrument/sample descriptors. A later
        // pattern cannot alias a descriptor, an earlier pattern, or EOF.
        let previous=dirEnd-1,validPatterns=true;
        for(let i=0;i<k;i++){
            const next=w(patternDir+4*i);
            if(next<=previous||next>=bytes){validPatterns=false;break;}
            previous=next;
        }
        if(!validPatterns)continue;
        const dir=Array.from({length:n+m},(_,i)=>w(p+HEADER+4*i));
        // mmutil writes independent descriptors in directory order, before
        // the pattern group. Refuse aliases, truncated descriptors and pointers
        // crossing the body/kind boundary rather than inheriting a raw range.
        if(dir.some((v,i)=>v<dirEnd||v+12>(dir[i+1]??firstPattern)))continue;
        if(result.has(address))return new Map();
        result.set(address,{instruments:dir.slice(0,n),samples:dir.slice(n,n+m)});
    }
    return result;
}
function prepare(rom,owners){
    const sites=new Map();
    if(owners?.length!==1)return {sites};
    const owner=owners[0],{bankSlot,bankCountSlot,bankAddress,moduleCount}=owner;
    const fixed=Number.isInteger(bankSlot)&&!(bankSlot&3)&&
        (bankSlot>=0x02000000&&bankSlot+12<=0x02040000||bankSlot>=0x03000000&&bankSlot+12<=0x03008000);
    if(!fixed||bankCountSlot!==bankSlot+8||!Number.isInteger(bankAddress)||bankAddress<ROM+0xc0||
        bankAddress-ROM>=rom.length||!Number.isInteger(moduleCount)||moduleCount<1||moduleCount>512||
        !Array.isArray(owner.modules)||owner.modules.length>moduleCount)return {sites};
    const entries=rows(rom,owner);
    if(!entries.size)return {sites};
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const ops=[0x4b04,0x469c,null,0x4461,0x0089,0x6940,0x58cb,0x18c0,0x4770,0x46c0];
    const used=new Set(),instrumentFunctions=new Set(),sampleFunctions=new Set();
    for(const at of find(rom,0xffff,0x4b04,0xc0,rom.length-23)){
        if((at&3)||!ops.every((op,i)=>op===null||h(at+2*i)===op)||
            w(at+20)!==0x3fffffff)continue;
        const op=h(at+4),kind=op===0x6883?"instruments":op===0x68c3?"samples":null;
        if(!kind||![...entries.values()].some(record=>record[kind].length))continue;
        const call=`NativeMaxmodDirectory.${kind}(g,R[0],R[3],R[1])`;
        sites.set(ROM+at+12,{guard:`${call}>=0`,assignment:`R[3]=${call};`});
        used.add(kind);
        if(kind==="instruments")instrumentFunctions.add(ROM+at);
        else sampleFunctions.add(ROM+at);
        if(sites.size>32)return {sites:new Map()};
    }
    // The channel update reads the module flag word's low byte from
    // its live player. Do not grant neighboring header fields or other readers.
    const monoState=[0x469a,0x2300,0x4652,0x7253,0x8153,0x8193,0x7a23,0x4680,
        0x4699,0x6927,0x075b,0xd50d,0x6972,0x7912,0x7833,0x78e5,0x0712];
    for(const at of find(rom,0xffff,0x7912,0xc0,rom.length-7)){
        const start=at-26;
        if(start<0xc0||(h(start-2)&0xff00)!==0x4b00||
            !monoState.every((op,i)=>h(start+2*i)===op))continue;
        const call="NativeMaxmodDirectory.flags(g,R[6],R[2])";
        sites.set(ROM+at,{guard:`${call}>=0`,assignment:`R[2]=${call};`});
        used.add("flags");
        if(sites.size>32)return {sites:new Map()};
    }
    const flags=new Map([...entries.keys()].map(body=>[body,rom.readUInt8(body-ROM+4)]).filter(([,v])=>v<=63));
    return {sites,entries,owner,used,instrumentFunctions,sampleFunctions,flags};
}
function emit(dir,plan){
    if(!plan?.sites.size)return;
    const {owner,entries,used}=plan,out=["package com.gba2apk.game;","final class NativeMaxmodDirectory {"];
    out.push("private static boolean owner(Game g){return Program.NO_CARTRIDGE&&"+
        `g.rw(${hex(owner.bankSlot)})==${hex(owner.bankAddress)}&&g.rw(${hex(owner.bankCountSlot)})==${owner.moduleCount};}`);
    if(used.has("flags")){
        out.push("static int flags(Game g,int player,int body){if(!owner(g)||(player&3)!=0||"+
            "!((player>=0x02000000&&player<=0x0203ffe8)||(player>=0x03000000&&player<=0x03007fe8))||"+
            "g.rw(player+20)!=body)return -1;switch(body){");
        for(const [body,flags] of plan.flags)
            out.push(`case ${hex(body)}:return g.rw(player+8)==${hex(body+HEADER)}?${flags}:-1;`);
        out.push("default:return -1;}}");
    }
    for(const kind of used){
        if(kind==="flags")continue;
        out.push(`static int ${kind}(Game g,int body,int table,int offset){`,
            "if(offset<0||(offset&3)!=0||!owner(g))return -1; switch(body){");
        for(const [body,record] of entries){
            const list=record[kind],table=body+HEADER+(kind==="samples"?4*record.instruments.length:0);
            if(list.length)out.push(`case ${hex(body)}:return table==${hex(table)}&&offset<${4*list.length}?${kind}${body}[offset>>>2]:-1;`);
        }
        out.push("default:return -1;}}");
        for(const [body,record] of entries)if(record[kind].length)
            out.push(`private static final int[] ${kind}${body}={${record[kind].join(",")}};`);
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeMaxmodDirectory.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
