"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const {translateThumb}=require("./arm.js");
const ROM=0x08000000,HEADER=0xc0,IWRAM=0x03000000,END=0x03007ffc;
const hex=n=>"0x"+(n>>>0).toString(16);
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const isRam=a=>a>=IWRAM&&a<=END&&(a&3)===0;

function inspect(rom,site){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const bounded=(p,n)=>Number.isInteger(p)&&p>=HEADER&&p+n<=rom.length;
    const setup=site-22;
    if(!bounded(setup,84)||(site&1))return null;
    const lit=(pos,reg)=>{
        const ins=h(pos);
        const p=((pos+4)&~3)+(ins&255)*4;
        return (ins&0xff00)===(0x4800|(reg<<8))&&bounded(p,4)?{p,value:w(p)}:null;
    };
    const core=[0x6811,0x1c08,0x302c,0x7800,0x2800,0xd003,0x8d88,0x4283,0xd1f5,0x2400];
    if(h(setup-4)!==0x0400||h(setup-2)!==0x0c03||h(setup+2)!==0x2401||h(setup+4)!==0xe007||
        h(site-2)!==0x3204||!core.every((v,i)=>h(site+2*i)===v))return null;
    const base=lit(setup,2);
    if(!base)return null;
    const slots=[];
    for(let i=0;i<7;i++){
        const at=site+20+8*i, r=lit(at,1);
        if(!r||!isRam(r.value)||slots.some(s=>s.value===r.value)||
            h(at+2)!==0x6810||h(at+4)!==(i===6?0x3018:0x6800|(i<<6))||h(at+6)!==0x6008)return null;
        slots.push(r);
    }
    const out=site+76;
    if(![0x1c20,0xbc10,0xbc02,0x4708].every((v,i)=>bounded(out+2*i,2)&&h(out+2*i)===v))return null;
    const from=base.value-ROM,rows=[],others=[],ids=new Set();
    if(!bounded(from,4)||(from&3))return null;
    for(let i=0;i<16&&bounded(from+4*i,4);i++){
        const ptr=w(from+4*i),desc=ptr-ROM;
        if(!bounded(desc,48)||(desc&3)||rows.some(r=>overlaps(r.desc-ROM,48,desc,48)))return null;
        const handlers=Array.from({length:5},(_,j)=>w(desc+4*j));
        if(handlers.some(p=>{
            const x=(p&~1)-ROM;
            if(!(p&1)||!bounded(x,4)||overlaps(x,4,desc,48))return true;
            const op=h(x);
            return (op&0xfe00)!==0xb400||translateThumb(op,ROM+x,h(x+2))===null;
        }))return null;
        const timing=w(desc+20),t=timing-ROM,size=w(desc+24),sector=w(desc+28),
            shift=h(desc+32),sectors=h(desc+34),hint=w(desc+36),
            waitWrite=h(desc+40),waitRead=h(desc+42),id=w(desc+44);
        if(!bounded(t,24)||(t&1)||overlaps(t,24,desc,48)||
            ![0x10000,0x20000,0x40000].includes(size)||shift<8||shift>14||sector!==1<<shift||
            sectors*sector!==size||hint!==0||waitWrite>3||waitRead>3||id>0xffff||
            (id!==0&&(!(id&255)||ids.has(id))))return null;
        const timers=Array.from({length:4},(_,j)=>{
            const at=t+j*6,ticks=h(at),reload=h(at+2),irq=h(at+4);
            return {ticks,reload,irq};
        });
        if(timers.some(r=>r.ticks<1||r.ticks>=0x8000||r.reload<0x8000||r.irq>0x1ff))return null;
        ids.add(id);rows.push({desc:ptr,handlers,timing,timers,size,sector,shift,sectors,waitWrite,waitRead,id});
        if(!id)break;
    }
    if(rows.length<2||rows[rows.length-1].id!==0)return null;
    const table=[[from,rows.length*4],...[base,...slots].map(r=>[r.p,4]),[setup-4,out+8-(setup-4)]];
    for(const r of rows){
        let desc=r.desc-ROM,t=r.timing-ROM;
        if(table.some(([a,n])=>overlaps(a,n,desc,48)||overlaps(a,n,t,24))||
            rows.some(q=>overlaps(t,24,q.desc-ROM,48)||q.timing!==r.timing&&overlaps(t,24,q.timing-ROM,24))||
            r.handlers.some(k=>table.some(([a,n])=>overlaps(a,n,(k&~1)-ROM,2))||
                rows.some(q=>overlaps((k&~1)-ROM,2,q.desc-ROM,48)||overlaps((k&~1)-ROM,2,q.timing-ROM,24))))return null;
    }
    return {site:ROM+site,base:base.value,epilogue:ROM+out,slots:slots.map(r=>r.value),rows};
}

const LOOKAHEAD=22;
const LOADS=[{op:0x6800,width:4,fn:"rw"},{op:0x7800,width:1,fn:"rb"},{op:0x8800,width:2,fn:"ldrh"}];
function parseLoad(op){
    const match=LOADS.find(k=>k.op===(op&0xf800));
    return match&&{...match,rn:(op>>>3)&7,rd:op&7,offset:((op>>>6)&31)*match.width};
}
function geometrySites(rom,plan,id){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),sites=new Map();
    const start=Math.max(HEADER,plan.site-ROM-0x4000),end=Math.min(rom.length-LOOKAHEAD,plan.site-ROM+0x4000);
    for(let p=start;p<end;p+=2){
        const ins=h(p),d=(ins>>>8)&7,lit=((p+4)&~3)+(ins&255)*4;
        if((ins&0xf800)!==0x4800||lit+4>rom.length||w(lit)!==plan.slots[6])continue;
        const load=parseLoad(h(p+2));
        if(!load||load.width!==4||load.rn!==d||load.offset!==0)continue;
        const base=load.rd;
        for(let q=p+4;q<p+LOOKAHEAD;q+=2){
            const op=h(q), v=parseLoad(op);
            if(v&&v.rn===base&&v.offset+v.width<=24){
                const a=`R[${v.rn}]+${v.offset}`;
                sites.set(ROM+q,`R[${v.rd}]=NativeFlashCatalog.field${id}(g,R[${base}],${v.offset},${v.width},${a});`);
            }
            // Only a short, straight consumer; stop at a branch, PC read, or
            // an unclassified instruction that might redefine the base.
            const ldLit=(op&0xf800)===0x4800,store=[0x6000,0x7000,0x8000].includes(op&0xf800);
            const immediate=(op&0xe000)===0x2000, shiftOrAdd=(op&0xe000)===0,
                alu=(op&0xfc00)===0x4000;
            if(v?v.rd===base:ldLit||immediate?((op>>>8)&7)===base:
                shiftOrAdd||alu?(op&7)===base:!store)break;
        }
    }
    return sites;
}
function timerSites(rom,plan,id){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),sites=new Map();
    const start=Math.max(HEADER,plan.site-ROM-0x4000),end=Math.min(rom.length-86,plan.site-ROM+0x4000);
    for(let p=start;p<end;p+=2){
        const ins=h(p),lit=((p+4)&~3)+(ins&255)*4;
        if((ins&0xff00)!==0x4900||lit+4>rom.length||w(lit)!==plan.slots[5])continue;
        if(![[2,0x0042],[4,0x1812],[6,0x0052],[8,0x6808],[10,0x1812],
            [64,0x8810],[66,0x8008],[68,0x3202],[70,0x8810],[72,0x8020],[80,0x8850],[82,0x8060]]
            .every(([d,v])=>h(p+d)===v))continue;
        for(const [off,back,field] of [[64,0,0],[70,2,1],[80,2,2]]){
            sites.set(ROM+p+off,`R[0]=NativeFlashCatalog.timer${id}(g,R[2]-${back},${field});`);
        }
    }
    return sites;
}
function prepare(rom){
    const plans=[],sites=new Map(),selectors=new Map();
    if(rom.length<HEADER+0x90)return {plans,sites,selectors};
    for(const p of find(rom,0xffff,0x6811,HEADER+26,rom.length-84)){
        const plan=inspect(rom,p);
        if(!plan)continue;
        const id=plans.length, references=[...geometrySites(rom,plan,id),...timerSites(rom,plan,id)];
        if(sites.has(plan.site)||selectors.has(plan.site)||references.some(([pos])=>sites.has(pos)||selectors.has(pos)))
            return {plans:[], sites:new Map(),selectors:new Map()};
        plans.push(plan);selectors.set(plan.site,id);
        for(const [pos,expr] of references)sites.set(pos,expr);
        if(plans.length===8)break;
    }
    return {plans,sites,selectors};
}
function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeFlashCatalog {"];
    for(const [i,p] of plans.entries()){
        const regs=p.slots;
        lines.push(`    static boolean select${i}(Game g){`,
            "        int[] r=g.R;",
            `        if(r[2]!=${hex(p.base)}||r[3]<0||r[3]>65535||r[4]!=1)return false;`,
            "        switch(r[3]){");
        for(const [j,row] of p.rows.entries()){
            lines.push(row.id?`        case ${row.id}:`:"        default:");
            row.handlers.concat(row.timing,row.desc+24).forEach((v,k)=>lines.push(`            g.ww(${hex(regs[k])},${hex(v)});`));
            lines.push(`            r[2]=${hex(p.base+j*4)};r[0]=${hex(row.desc+24)};r[1]=${hex(regs[6])};r[4]=${row.id?0:1};break;`);
        }
        lines.push("        }","        g.alu(10,3,0,r[3],true,false,false);",
            `        r[15]=${hex(p.epilogue)};`,"        return true;","    }");
        lines.push(`    static int field${i}(Game g,int base,int off,int width,int original){`,
            `        if(g.rw(${hex(regs[6])})==base){`,"            switch(base){");
        for(const row of p.rows){
            lines.push(`            case ${hex(row.desc+24)}:`,
                "                switch((off<<3)|width){",
                `                case 4:return ${row.size};`,
                `                case 33:return ${row.sector&255};`,
                `                case 34:case 36:return ${row.sector};`,
                `                case 65:return ${row.shift};`,
                `                case 66:return ${row.shift};`,
                `                case 68:return ${row.shift|(row.sectors<<16)};`,
                `                case 82:return ${row.sectors};`,
                `                case 130:return ${row.waitWrite};`,
                `                case 146:return ${row.waitRead};`,
                "                } break;");
        }
        lines.push("            }","        }",
            "        return width==4?g.rw(original):width==2?g.ldrh(original):g.rb(original);","    }");
        const tables=Array.from(new Map(p.rows.map(r=>[r.timing,r])).values());
        for(const [j,r] of tables.entries())lines.push(
            `    private static final int[][] TIMING${i}_${j}={${r.timers.map(t=>`{${t.ticks},${t.reload},${t.irq}}`).join(",")}};`);
        lines.push(`    static int timer${i}(Game g,int base,int field){`,
            `        int table=g.rw(${hex(regs[5])}),delta=base-table;`,
            "        if(field>=0&&field<3&&delta>=0&&delta<24&&delta%6==0)switch(table){");
        for(const [j,r] of tables.entries())lines.push(`            case ${hex(r.timing)}:return TIMING${i}_${j}[delta/6][field];`);
        lines.push("        }","        return g.ldrh(base+2*field);","    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeFlashCatalog.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={inspect,prepare,emit};
