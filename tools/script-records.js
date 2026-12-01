"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,hex=v=>"0x"+(v>>>0).toString(16);

function prepare(rom){
    const plans=[],sites=new Map(),targets=new Set(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),
        ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=p=>{
        const q=((p+4)&~3)+4*(h(p)&255);
        return ok(q,4)?w(q):null;
    };
    const call=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const is=(p,r)=>(h(p)&0xff00)===(0x4800|r<<8);
    const launches=new Map();
    for(const p of find(rom,0xffff,0x1c20,HEADER+10,rom.length-38)){
        const f=p-10;
        if(!eq(f,[0xb530,0x1c05])||!is(f+4,4)||!is(f+6,1)||!is(f+8,2)||
            !eq(f+16,[0x1c20,0x1c29])||!is(f+24,0)||
            !eq(f+30,[0x0600,0x0e00,0x2801,0xd0f8,0xbc30,0xbc01,0x4700]))continue;
        const init=call(f+12),start=call(f+20),runner=call(f+26),
            ctx=lit(f+4),base=lit(f+6),end=lit(f+8),length=(end-base)/4;
        if(ctx===null||(ctx&3)||!(ctx>=0x02000000&&ctx+124<=0x02040000||ctx>=0x03000000&&ctx+124<=0x03008000)||
            ctx!==lit(f+24)||base===null||end===null||(base&3)||!Number.isInteger(length)||length<32||length>256||
            !ok(base-ROM,4*length)||
            !eq(init,[0xb500,0x1c03,0x2000,0x7058,0x6098,0x7018,0x6058,0x65d9,0x661a])||
            !eq(start,[0x6081,0x2101,0x7041,0x2001,0x4770])||
            !eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
            !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
            !eq(call(runner+106),[0x4708]))continue;
        const opcodes=new Map();let halfRead=null;
        for(let i=0;i<length;i++){
            const target=w(base-ROM+4*i),a=target-ROM-1;
            if(!(target&1)||!ok(a,34))continue;
            if(eq(a,[0xb500])&&eq(a+6,[0x2000,0xbc02,0x4708])&&eq(call(a+2),[0x2100,0x7041,0x6081,0x4770])){
                opcodes.set(i,{kind:"end",target,arity:0});continue;
            }
            if(eq(a,[0xb500])&&eq(a+6,[0x0400,0x0c00])&&eq(a+14,[0x2000,0xbc02,0x4708])){
                const bit=call(a+10),rd=call(a+2);
                if(eq(rd,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])&&
                    eq(bit,[0xb510,0x0400,0x0c04,0x1c20])&&ok(call(bit+8),2)&&
                    eq(bit+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810])&&
                    ok(bit+28,12)&&[0x4301,0x4388].includes(h(bit+28))&&eq(bit+32,[0x2000,0xbc10,0xbc02,0x4708])&&
                    (halfRead===null||halfRead===rd)){
                    halfRead=rd;opcodes.set(i,{kind:"bit",target,arity:1});
                }
            }
        }
        if(halfRead===null||![...opcodes.values()].some(x=>x.kind==="end"))continue;
        for(let i=0;i<length;i++){
            const target=w(base-ROM+4*i),a=target-ROM-1;
            if(!(target&1)||!eq(a,[0xb530,0x1c05])||call(a+4)!==halfRead||
                !eq(a+8,[0x0400,0x0c00])||!ok(call(a+12),2)||!eq(a+16,[0x1c04,0x1c28])||
                call(a+20)!==halfRead||!eq(a+24,[0x8020,0x2000,0xbc30,0xbc02,0x4708]))continue;
            opcodes.set(i,{kind:"var",target,arity:2});
        }
        launches.set(f,{base,runner,halfRead,opcodes,streams:new Map()});
        if(launches.size>8)return {plans:[],sites:new Map(),targets:new Set()};
    }
    if(!launches.size)return {plans,sites,targets};
    for(const p of find(rom,0xf800,0xf000,HEADER+2,rom.length-3)){
        const model=launches.get(call(p));
        if(!model||!is(p-2,0)||model.streams.size>=48)continue;
        const source=lit(p-2),from=source-ROM;
        if(source===null||model.streams.has(source)||!ok(from,4))continue;
        const commands=[];
        for(let off=from;commands.length<256&&ok(off,1);){
            const opcode=rom.readUInt8(off),command=model.opcodes.get(opcode);
            if(!command||!ok(off,1+2*command.arity))break;
            const operands=Array.from({length:command.arity},(_,i)=>h(off+1+2*i));
            if(command.kind==="bit"&&operands[0]>=0x8000||
                command.kind==="var"&&!(operands[0]>=0x4000&&operands[0]<0x8000))break;
            commands.push({offset:ROM+off,opcode,...command,operands});
            if(command.kind==="end"){
                if(commands.length>=3&&commands.some(x=>x.kind==="bit"))
                    model.streams.set(source,commands);
                break;
            }
            off+=1+2*command.arity;
        }
    }
    for(const model of launches.values()){
        if(!model.streams.size)continue;
        const commands=[...model.streams.values()].flat();
        if(commands.length>2048)continue;
        const bytes=new Map(),callbacks=new Map();
        for(const {offset,opcode,target,operands} of commands){
            bytes.set(offset,opcode);callbacks.set(model.base+4*opcode,target);
            for(const [i,v] of operands.entries()){
                bytes.set(offset+1+2*i,v&255);bytes.set(offset+2+2*i,v>>>8);
            }
        }
        const i=plans.push({bytes,callbacks,streams:model.streams})-1;
        const {runner,halfRead}=model;
        for(const [at,reg,src] of [[runner+84,1,2],[halfRead+4,0,2],[halfRead+10,1,2]])
            sites.set(ROM+at,`R[${reg}]=NativeScriptRecords.byte${i}(g,R[${src}]);`);
        sites.set(ROM+runner+102,`R[1]=NativeScriptRecords.handler${i}(g,R[1]);`);
        for(const v of callbacks.values())targets.add(v);
    }
    return {plans,sites,targets};
}

function emit(dir,plans){
    const out=["package com.gba2apk.game;","final class NativeScriptRecords {"];
    for(const [i,{bytes,callbacks}] of plans.entries()){
        const ordered=[...bytes].sort((a,b)=>a[0]-b[0]),parts=[];
        for(let k=0;k<ordered.length;k+=64)parts.push(ordered.slice(k,k+64));
        out.push(`static int byte${i}(Game g,int p){`);
        for(const [j,part] of parts.entries())
            out.push(`if(p>=${hex(part[0][0])}&&p<=${hex(part.at(-1)[0])})return bytes${i}_${j}(g,p);`);
        out.push("return g.rb(p);}");
        for(const [j,part] of parts.entries())
            out.push(`private static int bytes${i}_${j}(Game g,int p){switch(p){`,
                ...part.map(([a,v])=>`case ${hex(a)}:return ${v};`),"default:return g.rb(p);}}");
        out.push(`static int handler${i}(Game g,int p){switch(p){`,
            ...[...callbacks].map(([a,v])=>`case ${hex(a)}:return ${hex(v)};`),"default:return g.rw(p);}}");
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeScriptRecords.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
