"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,hex=v=>"0x"+(v>>>0).toString(16);

function prepare(rom,world=[]){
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
        // Build additional operands from verified handlers, including
        // an acyclic closure for conditional subroutine targets.
        for(let i=0;i<length;i++){
            const target=w(base-ROM+4*i),a=target-ROM-1;
            if(!(target&1)||!ok(a,46))continue;
            if(eq(a,[0xb500])&&eq(a+6,[0x2000,0xbc02,0x4708])){
                const pop=call(a+2);
                if(eq(pop,[0xb510,0x1c04])&&eq(pop+8,[0x60a0,0xbc10,0xbc01,0x4700])&&
                    eq(call(pop+4),[0xb500,0x1c02,0x7810,0x2800,0xd008,0x3801,0x7010]))
                    opcodes.set(i,{kind:"return",target,arity:0});
            }else if(eq(a,[0xb530,0x1c04])&&call(a+4)===halfRead&&call(a+20)===halfRead&&
                eq(a+8,[0x0400,0x0c00])&&ok(call(a+12),2)&&eq(a+16,[0x8805,0x1c20])&&
                eq(a+24,[0x1c01,0x0409,0x0c09,0x1c28])&&eq(a+36,[0x70a0,0x2000,0xbc30,0xbc02,0x4708])&&
                eq(call(a+32),[0xb500,0x0400,0x0c00,0x0409,0x0c09,0x4288,0xd201,0x2000,0xe004,
                    0x4288,0xd001,0x2002,0xe000,0x2001,0xbc02,0x4708])){
                opcodes.set(i,{kind:"compare",target,arity:2});
            }else if(eq(a,[0xb500])&&call(a+2)===halfRead&&eq(a+6,[0x0400,0x0c00])&&
                ok(call(a+10),2)&&eq(a+14,[0x0600,0x0e00])&&ok(call(a+18),2)&&
                eq(a+22,[0x2000,0xbc02,0x4708])){
                opcodes.set(i,{kind:"narrow",target,arity:1});
            }else if(eq(a,[0xb530,0x1c05,0x68a8,0x7804,0x3001,0x60a8,0x1c28])&&
                ok(a,54)&&eq(a+18,[0x1c02])&&is(a+20,1)&&eq(a+22,[0x0060,0x1900,0x78ab,0x18c0,
                    0x1840,0x7800,0x2801,0xd103,0x1c28,0x1c11])&&eq(a+46,[0x2000,0xbc30,0xbc02,0x4708])){
                const rd=call(a+14),push=call(a+42),table=lit(a+20),at=table-ROM;
                if(!eq(rd,[0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
                    0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708])||
                    !eq(push,[0xb530,0x1c04,0x1c0d,0x68a1])||!ok(call(push+8),2)||
                    !eq(push+12,[0x60a5,0xbc30,0xbc01,0x4700])||!ok(at,18)||
                    ![1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1].every((v,i)=>rom.readUInt8(at+i)===v))continue;
                opcodes.set(i,{kind:"call-if",target,params:[1,4],wordRead:rd,take:a,table});
            }
        }
        launches.set(f,{base,runner,halfRead,opcodes,streams:new Map()});
        if(launches.size>8)return {plans:[],sites:new Map(),targets:new Set()};
    }
    if(!launches.size)return {plans,sites,targets};
    function close(model,source){
        const from=source-ROM;
        if(source===null||model.streams.size>=48||model.streams.has(source)||!ok(from,3))return;
        const commands=new Map(),owned=new Map(),pending=[[from,false]];
        let valid=true,terminal=false;
        while(valid&&pending.length&&commands.size<256){
            let [off,child]=pending.pop();
            while(valid&&commands.size<256){
                if(commands.has(off)){valid=false;break;}
                if(!ok(off,1)){valid=false;break;}
                const opcode=rom.readUInt8(off),command=model.opcodes.get(opcode);
                const params=command?.params??Array(command?.arity??0).fill(2),size=1+params.reduce((x,y)=>x+y,0);
                if(!command||!ok(off,size)){valid=false;break;}
                let p=off+1;
                const operands=params.map(n=>{
                    const v=n===1?rom.readUInt8(p):n===2?h(p):w(p);
                    p+=n;return v;
                });
                if(command.kind==="bit"&&operands[0]>=0x8000||
                    ["compare","var"].includes(command.kind)&&!(operands[0]>=0x4000&&operands[0]<0x8000)||
                    command.kind==="call-if"&&(operands[0]>=6||!ok(operands[1]-ROM,1)||
                        operands[1]-ROM<=off||Math.abs(operands[1]-source)>0x4000)){
                    valid=false;break;
                }
                for(let k=0;k<size;k++){
                    if(owned.has(off+k)){valid=false;break;}
                    owned.set(off+k,off);
                }
                if(!valid)break;
                commands.set(off,{offset:ROM+off,opcode,...command,params,operands});
                if(command.kind==="call-if")pending.push([operands[1]-ROM,true]);
                if(command.kind==="end"||command.kind==="return"&&child){terminal=true;break;}
                off+=size;
            }
        }
        if(valid&&terminal&&!pending.length&&commands.size>=3&&commands.size<256)
            model.streams.set(source,[...commands.values()]);
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+2,rom.length-3)){
        const model=launches.get(call(p));
        if(model&&is(p-2,0))close(model,lit(p-2));
    }
    for(const model of launches.values())for(const plan of world){
        for(const {tag,target} of plan.triggers.values())if(tag&1)close(model,target);
        for(const target of plan.predicateRoots??[])close(model,target);
    }
    for(const model of launches.values()){
        if(!model.streams.size)continue;
        const commands=[...model.streams.values()].flat();
        if(commands.length>2048)continue;
        const bytes=new Map(),callbacks=new Map(),more=new Map();
        for(const {offset,opcode,target,operands,params,wordRead,take,table} of commands){
            bytes.set(offset,opcode);callbacks.set(model.base+4*opcode,target);
            let a=offset+1;
            for(const [i,v] of operands.entries())for(let j=0;j<params[i];j++)bytes.set(a++,(v>>>(8*j))&255);
            if(wordRead!==undefined){
                for(const [off,reg,src] of [[6,6,0],[12,5,0],[18,4,0],[24,0,2]])
                    more.set(wordRead+off,{reg,src,plus:off===18||off===24?1:0});
                more.set(take+6,{reg:4,src:0,plus:0});more.set(take+32,{reg:0,src:0,plus:0});
                for(let j=0;j<18;j++)bytes.set(table+j,rom.readUInt8(table-ROM+j));
            }
        }
        const i=plans.push({bytes,callbacks,streams:model.streams})-1;
        const {runner,halfRead}=model;
        for(const [at,reg,src] of [[runner+84,1,2],[halfRead+4,0,2],[halfRead+10,1,2]])
            sites.set(ROM+at,`R[${reg}]=NativeScriptRecords.byte${i}(g,R[${src}]);`);
        for(const [at,{reg,src,plus}] of more)sites.set(ROM+at,`R[${reg}]=NativeScriptRecords.byte${i}(g,R[${src}]+${plus});`);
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
