"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates"),
    {decodeHeapWramLz77}=require("./bios-visual-lowering");
const ROM=0x08000000,HEADER=0xc0,END=0x02040000;
const overlaps=(p,n,q,m)=>p<q+m&&q<p+n;
const hex=n=>"0x"+(n>>>0).toString(16);
function prepare(rom,tilesetGraphics=[]){
    const readers=new Map(),swis=new Map(),plans=[],assets=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!ok(HEADER,64))return {readers,swis,plans,assets};
    const shape=(p,ops)=>!(p&1)&&ok(p,2*ops.length)&&ops.every((op,i)=>{
        const mask=(op&0xf800)===0x4800?0xff00:op===0xf000||op===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===op;
    });
    const bl=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    const lit=p=>{
        const slot=((p+4)&~3)+4*(h(p)&255);
        return ok(slot,4)?{slot,value:w(slot)}:null;
    };
    const calls=[];
    for(const p of find(rom,0xf800,0xf000,HEADER+6,rom.length-3)){
        if((h(p+2)&0xf800)===0xf800)calls.push({p,dest:bl(p)});
    }
    const roots=new Map(),parents=new Map();
    for(const p of find(rom,0xffff,0x7868,HEADER+4,rom.length-42)){
        const start=p-4;
        if(!shape(start,[0xb530,0x1c05,0x7868,0x7008,0x78a8,0x7048,0x78e8,0x7088,0x2000,0x70c8,0x6808,
            0xf000,0xf800,0x1c04,0x2c00,0xd003,0x1c28,0x1c21,0xf000,0xf800,0x1c20,0xbc30,0xbc02,0x4708]))continue;
        const target=bl(start+36),alloc=bl(start+22);
        if(!shape(target,[0xdf11,0x4770])||!ok(alloc,2)||overlaps(alloc,2,start,48))continue;
        roots.set(start,{start,target,link:ROM+start+41,sources:new Set()});
    }
    if(!roots.size)return {readers,swis,plans,assets};
    for(const {p,dest} of calls){
        const wrapper=roots.get(dest);
        if(!wrapper)continue;
        traceSource(wrapper,p,0,false);
        const parent=p-44;
        // Context: a scheduled BG queue gives its source in R1, then calls
        // the allocator with that preserved source and a size output slot.
        if(shape(parent,[0xb5f0,0x464f,0x4646,0xb4c0,0xb082,0x1c0c,0x1c15,0x9909,0x0600,0x0e00,
            0x4680,0x041b,0x0c1b,0x4699,0x0609,0x0e0f,0x4e00,0x8830,0x281f,0xd81f,0x1c20,0xa901,0xf000,0xf800]))
            parents.set(parent,wrapper);
    }
    for(const {p,dest} of calls){
        const wrapper=parents.get(dest);
        if(!wrapper)continue;
        traceSource(wrapper,p,1,true);
    }
    for(const {heap,source} of tilesetGraphics){
        const wrapper=roots.get(heap);
        if(wrapper)note(wrapper,{slot:heap,value:source},heap,heap);
    }
    let total=0;
    for(const r of roots.values())for(const p of r.sources)if(!assets.has(p.source)){
        total+=p.data.length;
        if(total>0x100000||assets.size>=128)return {readers:new Map(),swis:new Map(),plans:[],assets:new Map()};
        assets.set(p.source,{...p,index:assets.size});
    }
    for(const r of roots.values())if(r.sources.size){
        const id=plans.push({...r,indices:[...new Set([...r.sources].map(a=>assets.get(a.source).index))]})-1;
        for(let part=1;part<=3;part++)readers.set(ROM+r.start+4*part,
            `R[0]=NativeHeapLz77Assets.header${id}(g,R[5],${part});`);
        const k=ROM+r.target;
        if(!swis.has(k))swis.set(k,[]);
        swis.get(k).push(id);
    }
    return {readers,swis,plans,assets};
    // A bounded backward slice of the argument, not a search for any LZ header.
    // Only cross instructions with a known destination and no control transfer.
    function traceSource(wrapper,p,reg,queue){
        for(let q=p-2;q>=Math.max(HEADER,p-16);q-=2){
            const ins=h(q),op=ins&0xf800;
            if(op===0x4800){ // LDR Rd, [PC, #imm]
                if(((ins>>>8)&7)!==reg)continue;
                const arg=lit(q);
                if(arg)note(wrapper,arg,p,q);
                return;
            }
            if((ins&0xffc0)===0x1c00||(ins&0xffc0)===0){ // ADD #0 or LSL #0
                if((ins&7)===reg)reg=(ins>>>3)&7;
                continue;
            }
            if((ins&0xff00)===0x4600){ // MOV, including a high register
                const dst=(ins&7)|((ins>>>4)&8),src=(ins>>>3)&15;
                if(dst>=13||src>=13)return; // do not treat PC, SP or LR as an alias
                if(dst===reg)reg=src;
                continue;
            }
            if(op===0x2000||op===0xa800){ // immediate or SP-relative address
                if(((ins>>>8)&7)===reg)return;
                continue;
            }
            if(queue&&(ins&0xf800)===0x9000)continue; // STR Rd, [SP, #imm]
            return;
        }
    }
    function note(wrapper,arg,caller,begin){
        const p=arg.value-ROM;
        if(!ok(p,6)||(p&3))return;
        const d=decodeHeapWramLz77(rom,arg.value);
        if(!d||!d.size||d.size>0x12000||
            [[arg.slot,4],[begin,caller-begin+4],[wrapper.start,48],[wrapper.target,4]].some(([s,n])=>overlaps(s,n,p,d.end-p)))
            return;
        if(!Array.from(wrapper.sources).some(r=>r.source===arg.value))
            wrapper.sources.add({source:arg.value,end:ROM+d.end,data:d.data});
    }
}

function emit(dir,plan){
    const lines=["package com.gba2apk.game;","final class NativeHeapLz77Assets {"];
    const all=[...plan.assets.values()];
    for(const p of all){
        lines.push(`    private static final String[] IMAGE${p.index}=image${p.index}();`,
            `    private static String[] image${p.index}(){return new String[]{`);
        for(let off=0;off<p.data.length;off+=512){
            let out="";
            for(let i=off;i<Math.min(off+512,p.data.length);i++)out+=("0"+p.data[i].toString(16)).slice(-2);
            lines.push(JSON.stringify(out)+",");
        }
        lines.push("    };}");
    }
    for(const [i,r] of plan.plans.entries()){
        lines.push(`    static int header${i}(Game g,int source,int field){`, "        switch(source){");
        for(const j of r.indices){
            const p=all[j];lines.push(`        case ${hex(p.source)}:return (${p.data.length}>>>(8*(field-1)))&255;`);
        }
        lines.push("        }","        return g.rb(source+field);","    }",
            `    static boolean unpack${i}(Game g){`,
            "        int[] r=g.R;int dst=r[1];",
            `        if(r[14]!=${hex(r.link)}||dst!=r[4]||r[0]!=r[5]||dst<0x02000000||(dst&3)!=0)return false;`,
            "        switch(r[0]){");
        for(const j of r.indices){
            const p=all[j],n=p.data.length;
            lines.push(`        case ${hex(p.source)}:if(dst>${hex(END-n)})return false;`,
                `            g.installBiosDecoded(${hex(p.source)},dst,0,${hex(p.end)},dst+${n},dst+${n},false,false,true,IMAGE${j});`,
                "            return true;");
        }
        lines.push("        }","        return false;","    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeHeapLz77Assets.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
