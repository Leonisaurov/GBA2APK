"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0;
const hex=n=>"0x"+(n>>>0).toString(16),overlap=(a,n,b,m)=>a<b+m&&b<a+n;
function prepare(rom){
    const plans=[],sites=new Map(),sources=[],loaders=new Map(),lists=new Map(),
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const valid=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!valid(HEADER,78))return {plans,sites,sources};
    const shape=(p,a)=>!(p&1)&&valid(p,2*a.length)&&a.every((v,i)=>{
        const mask=(v&0xf800)===0x4800?0xff00:v===0xf000||v===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===v;
    });
    const lit=p=>{
        const at=((p+4)&~3)+4*(h(p)&255);
        return valid(at,4)?{at,addr:w(at)}:null;
    };
    const bl=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    for(const p of find(rom,0xffff,0x88a8,HEADER+4,rom.length-72)){
        const fn=p-4;
        if(!shape(fn,[0xb530,0x1c05,0x88a8,0xf000,0xf800,0x0600,0x0e04,0x2cff,0xd001,0x1c20,0xe017,
            0x4800,0xf000,0xf800,0x0600,0x0e04,0x2cff,0xd00f,0x4900,0x0060,0x1840,0x88a9,0x8001,0x6828,
            0x0121,0xf000,0xf800,0x1c20,0xe005])||!shape(fn+68,[0x20ff,0xbc30,0xbc02,0x4708]))continue;
        const finder=bl(fn+6),leaf=bl(fn+50);
        if(!valid(finder,2)||finder!==bl(fn+24)||
            !shape(leaf,[0xb500,0x0409,0x2280,0x0452,0x1889,0x0c09,0x2220,0xf000,0xf800,0xbc01,0x4700]))continue;
        const tag=lit(fn+22),ram=lit(fn+36);
        if(!tag||tag.addr!==65535||!ram||ram.addr<0x03000000||ram.addr>0x03007fdc||(ram.addr&1))continue;
        loaders.set(fn,{fn,helper:ROM+bl(leaf+14),rows:new Map(),lists:new Set(),leaf});
    }
    if(!loaders.size)return {plans,sites,sources};
    const calls=[];
    for(const p of find(rom,0xf800,0xf000,HEADER+2,rom.length-3))
        if((h(p+2)&0xf800)===0xf800)calls.push({p,dest:bl(p)});
    for(const {p,dest} of calls){
        const loader=loaders.get(dest),fn=p-26;
        if(loader&&shape(fn,[0xb530,0x1c05,0x2400,0xe002,0x1c60,0x0600,0x0e04,0x00e0,0x1941,0x6808,0x2800,
            0xd006,0x1c08,0xf000,0xf800,0x0600,0x0e00,0x28ff,0xd1f0,0xbc30,0xbc01,0x4700])){
            lists.set(fn,loader);loader.lists.add(fn);
        }
    }
    for(const {p,dest} of calls){
        const direct=loaders.get(dest),list=lists.get(dest),loader=direct||list;
        if(!loader||(h(p-2)&0xff00)!==0x4800)continue;
        const ref=lit(p-2);
        if(!ref||ref.addr&3)continue;
        const base=ref.addr-ROM,rows=[];
        for(let i=0;i<(list?32:1);i++){
            const at=base+8*i;if(!valid(at,8))break;
            const data=w(at),tag=h(at+4);
            if(data===0&&w(at+4)===0&&list){rows.push({addr:ROM+at,data:0,tag:0});break;}
            if(!valid(data-ROM,32)||(data&1)||tag===65535||h(at+6)!==0||
                overlap(data-ROM,32,at,8)||overlap(data-ROM,32,loader.fn,76)||
                overlap(data-ROM,32,loader.leaf,22)||overlap(data-ROM,32,p-2,6))break;
            if(Array.from({length:16},(_,i)=>h(data-ROM+2*i)).some(q=>(q&0x8000)!==0))break;
            rows.push({addr:ROM+at,data,tag});
        }
        if(!rows.length||(list?rows[rows.length-1].data!==0:rows.length!==1))continue;
        for(const r of rows){
            loader.rows.set(r.addr,r);
            if(r.data)sources.push({helper:loader.helper,source:r.data,bytes:32});
        }
        if(sources.length>512)return {plans:[],sites:new Map(),sources:[]};
    }
    // A tag finder can return an index into a static palette catalog.
    // Prove that the subsequent load consumes exactly that same catalog
    // and reaches the regular, independently verified palette loader.
    for(const {p,dest:lookup} of calls){
        const f=p-6;
        if(!shape(f,[0xb500,0x0400,0x0c00,0xf000,0xf800,0x0600,0x0e01,0x4800,0x4281,0xd004,0x00c8,
            0x4900,0x1840,0xf000,0xf800,0xbc01,0x4700])||
            !shape(lookup,[0xb570,0x0400,0x0c05,0x2200,0x4800,0x8881,0x4b00,0x1c04,0x4299,0xd015,
                0x1c26,0x1c19,0x00d0,0x1980,0x8880,0x42a8,0xd106,0x1c10,0xe00d])||
            !shape(lookup+48,[0x1c50,0x0600,0x0e02,0x00d0,0x1900,0x8880,0x4288,0xd1eb,0x20ff,
                0xbc70,0xbc02,0x4708]))continue;
        const take=bl(f+26);
        if(!shape(take,[0xb510,0x1c04,0x88a0,0xf000,0xf800,0x0600,0x0e00,0x28ff,0xd105,0x1c20,
            0xf000,0xf800,0x0600,0x0e00,0xe000,0x20ff,0xbc10,0xbc02,0x4708]))continue;
        const loader=loaders.get(bl(take+20)),source=lit(f+22),read=lit(lookup+8),
            fb=lit(f+14),endTag=lit(lookup+12),base=source?.addr-ROM;
        if(!loader||!source||!read||!fb||!endTag||source.addr!==read.addr||fb.addr!==endTag.addr||
            !valid(base,24)||(base&3)||bl(take+6)!==bl(loader.fn+6))continue;
        const rows=[],tags=new Set();let stop=false;
        for(let i=0;i<64&&valid(base+8*i,8);i++){
            const q=base+8*i,data=w(q),tag=h(q+4),s=data-ROM;
            if(!data&&w(q+4)===0){stop=true;break;}
            if(!valid(s,32)||(data&3)||w(q+4)!==tag||tags.has(tag)||tag===endTag.addr||
                overlap(s,32,f,36)||overlap(s,32,lookup,72)||
                Array.from({length:16},(_,n)=>h(s+2*n)).some(x=>x>32767))break;
            tags.add(tag);rows.push({addr:ROM+q,data,tag});
        }
        if(!stop||rows.length<2||rows.some(r=>overlap(r.data-ROM,32,base,8*(1+rows.length)))||
            sources.length+rows.length>512)continue;
        loader.lookups??=new Set();
        loader.lookups.add(lookup);
        loader.takes??=new Set();loader.takes.add(take);
        for(const r of rows){
            if(!loader.rows.has(r.addr))sources.push({helper:loader.helper,source:r.data,bytes:32});
            loader.rows.set(r.addr,r);
        }
    }
    for(const p of loaders.values())if(p.rows.size){
        const i=plans.push(p)-1;
        for(const [off,rd,field] of [[4,0,true],[42,1,true],[46,0,false]])
            sites.set(ROM+p.fn+off,`R[${rd}]=NativeSpritePaletteCatalog.field${i}(g,R[5],${field});`);
        for(const l of p.lists)sites.set(ROM+l+18,`R[0]=NativeSpritePaletteCatalog.field${i}(g,R[1],false);`);
        for(const f of p.takes??[])sites.set(ROM+f+4,`R[0]=NativeSpritePaletteCatalog.field${i}(g,R[4],true);`);
        for(const f of p.lookups??[])for(const [off,r] of [[10,1],[28,0],[58,0]])
            sites.set(ROM+f+off,`R[${r}]=NativeSpritePaletteCatalog.field${i}(g,R[0],true);`);
    }
    return {plans,sites,sources};
}
function emit(dir,plans){
    const out=["package com.gba2apk.game;","final class NativeSpritePaletteCatalog {"];
    for(const [i,p] of plans.entries()){
        out.push(`    static int field${i}(Game g,int address,boolean tag){`,"        switch(address){");
        for(const r of p.rows.values())out.push(`            case ${hex(r.addr)}:return tag?${r.tag}:${hex(r.data)};`);
        out.push("        } return tag?g.ldrh(address+4):g.rw(address);","    }");
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeSpritePaletteCatalog.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
