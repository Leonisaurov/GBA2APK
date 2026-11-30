"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates"),
    graph=require("./mp2k-track"),callbacks=require("./thumb-callback-catalog");
const ROM=0x08000000,HEADER=0xc0,hex=n=>"0x"+n.toString(16);
const EVENT=1,ARG=2,LINK=4;
function prepare(rom,songs){
    const sites=new Map(),banks=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fit=(p,n)=>p>=HEADER&&p+n<=rom.length,shape=(p,ops)=>!(p&1)&&fit(p,2*ops.length)&&ops.every((o,i)=>h(p+2*i)===o);
    const bl=p=>{
        if(!fit(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return -1;
        return p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    };
    const sig=[0x6c2a,0x7811,0x2980,0xd201,0x79e9,0xe004,0x3201,0x642a,
        0x29bd,0xd300,0x71e9,0x29cf,0xd308,0x4640,0x6b83,0x1c08,0x38cf,0x1c39,0x1c2a];
    if(!songs.length||!fit(HEADER,64))return {sites,banks};
    const engine=[];
    for(const p of find(rom,0xffff,0x6c2a,HEADER,rom.length-80+1)){
        if(!shape(p,sig)||!shape(p+42,[0xe015,0x29b0,0xd90e,0x1c08,0x38b1,0x72b8,0x4643,0x6b5b,0x0080,0x581b,
            0x1c38,0x1c29])||!shape(p+70,[0x7828,0x2800,0xd033,0xe004]))continue;
        const trunk=bl(p+38);
        if(trunk!==bl(p+66)||!shape(trunk,[0x4718]))continue;
        const linked=songs.filter(plan=>Math.abs(plan.driver-p)<=0x8000);
        if(!linked.length)continue;
        engine.push({p,linked});
    }
    if(!engine.length||engine.length>4)return {sites,banks};
    const sections=[];
    for(const p of songs){
        sections.push([p.base-ROM,p.rows.length*8],[p.driver,0xd0]);
        if(p.ps)sections.push([p.ps.base-ROM,12*p.ps.rows.length]);
        for(const r of p.headers.values())sections.push([r.addr-ROM,8+4*r.count],[r.voice-ROM,12]);
    }
    const result={sites,banks,roots:0,accepted:0,conflicts:0};
    for(const e of engine){
        const {p,linked}=e;
        const setters=new Set(),tables=[];
        // The jump table must be initialized by the independently validated
        // loader; controls must then converge on the same cursor helper.
        for(let q=Math.max(HEADER,p-0x1000);q+22<Math.min(p+0x1000,rom.length);q+=2){
            if(h(q)!==0x6813)continue;
            const tab=callbacks.inspect(rom,q);
            if(!tab||tab.targets.length!==36)continue;
            const starts=tab.targets.map(x=>(x&~1)-ROM),common=[9,10,11,13,14,15,16,18,20,23].map(i=>bl(starts[i]+2));
            if(common.some(x=>x!==common[0])||!shape(common[0],[0x6c0a,0x1c53,0x640b,0x7813,0xe7ed]))continue;
            setters.add(common[0]+6);tables.push({tab,starts});
            sections.push([tab.base-ROM,144]);
        }
        const intervals=graph.intervals([...sections,[p,80]]),roots=new Set();
        for(const plan of linked)for(const r of plan.headers.values())for(const x of r.streams)roots.add(x);
        result.roots+=roots.size;
        const bytes=new Map(),bad=new Set();
        function insert(a,value,role){
            const prev=bytes.get(a);
            if(bad.has(a))return;
            if(prev&&prev.value!==value){bad.add(a);bytes.delete(a);return;}
            bytes.set(a,{value,role:(prev?prev.role:0)|role});
        }
        for(const root of roots){
            const out=graph.parse(rom,root,intervals);
            if(out.failure)continue;
            result.accepted++;
            for(const r of out.commands){
                const first=r.explicit?r.opcode:r.operands[0]?.value;
                if(first!==undefined)insert(r.address,first,EVENT);
                for(const o of r.operands){
                    if(o.kind==="track"){
                        for(let i=0;i<4;i++)insert(o.address+i,o.value>>>(i*8)&255,LINK);
                    }else insert(o.address,o.value,ARG);
                }
            }
        }
        result.conflicts+=bad.size;
        if(!bytes.size)continue;
        const i=banks.size;banks.set(i,bytes);
        const put=(pc,dst,src,delta,mask)=>sites.set(ROM+pc,
            `R[${dst}]=NativeMp2kTrack.read${i}(g,R[${src}]+${delta},${mask});`);
        put(p+2,1,2,0,EVENT);
        for(const q of setters)put(q,3,2,0,ARG);
        for(const {starts} of tables){
            const v=starts[12],j=starts[1],r=starts[4],u=starts[29];
            if(shape(v,[0x46f4,0x6c0a,0x7813,0x3201,0x640a,0x005a,0x18d2,0x0092]))put(v+4,3,2,0,ARG);
            if(shape(j,[0xb500,0x6c0a,0x78d0,0x0200,0x7893,0x4318,0x0200,0x7853,0x4318,0x0200])&&
                shape(bl(j+20),[0x7813,0xb401,0x0e50,0xd105])){
                put(j+4,0,2,3,LINK);put(j+8,3,2,2,LINK);put(j+14,3,2,1,LINK);
                put(bl(j+20),3,2,0,LINK);
            }
            if(shape(r,[0xb500,0x6c0a,0x7813,0x2b00,0xd102,0x3201,0x640a]))put(r+4,3,2,0,ARG);
            if(shape(u,[0xb430,0x6c0a,0x7813,0x2b80,0xd203,0x714b,0x3201,0x640a]))put(u+4,3,2,0,EVENT|ARG);
        }
    }
    return result;
}
function emit(dir,banks){
    const lines=["package com.gba2apk.game;","final class NativeMp2kTrack {",
        "    private static int hex(String s,int at){return Character.digit(s.charAt(at),16);}",
        "    private static int pair(String s,int at){return 16*hex(s,at)+hex(s,at+1);}",
        "    private static int lookup(String s,int off,int role){int l=0,r=s.length()/5;",
        "        while(l<r){int m=(l+r)>>>1,c=pair(s,m*5);if(c<off)l=m+1;else r=m;}",
        "        int p=l*5;return p<s.length()&&pair(s,p)==off&&(hex(s,p+2)&role)!=0?pair(s,p+3):-1;}",
    ];
    const pair=x=>(x<16?"0":"")+x.toString(16);
    for(const [id,entries] of banks){
        const pages=new Map(),groups=new Map();
        for(const [a,x] of [...entries].sort((x,y)=>x[0]-y[0])){
            const p=a>>>8,grp=p>>>6;
            if(!pages.has(p)){
                if(!groups.has(grp))groups.set(grp,[]);
                groups.get(grp).push(p);pages.set(p,[]);
            }
            pages.get(p).push(pair(a&255)+x.role.toString(16)+pair(x.value));
        }
        lines.push(`    static int read${id}(Game g,int p,int role){int value;switch(p>>>14){`);
        for(const [n] of groups)lines.push(`        case ${n}:value=bank${id}_${n}(p,role);break;`);
        lines.push("        default:return g.rb(p);","        }return value<0?g.rb(p):value;","    }");
        for(const [n,ids] of groups){
            lines.push(`    private static int bank${id}_${n}(int p,int role){switch(p>>>8){`);
            for(const i of ids)lines.push(`        case ${i}:return lookup("${pages.get(i).join("")}",p&255,role);`);
            lines.push("        default:return -1;}","    }");
        }
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeMp2kTrack.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
