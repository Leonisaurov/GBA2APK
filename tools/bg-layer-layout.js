"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,IWRAM=0x03000000,END=0x03007ffc;
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
const hex=n=>"0x"+(n>>>0).toString(16);
function prepare(rom){
    const maps=new Map(),plans=[],sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const good=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!good(HEADER,200))return {plans,sites};
    const shape=(p,a)=>!(p&1)&&good(p,2*a.length)&&a.every((v,i)=>{
        const mask=(v&0xf800)===0x4800?0xff00:v===0xf000||v===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===v;
    });
    const lit=p=>{
        const slot=((p+4)&~3)+4*(h(p)&255);
        return good(slot,4)?{slot,value:w(slot)}:null;
    };
    const bl=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    // A blend-control builder ORs the independent target-B background
    // flags, then forwards them to a verified GPU register setter.
    for(const p of find(rom,0xffff,0x8841,HEADER+2,rom.length-26)){
        if(!shape(p-2,[0x4800,0x8841,0x8882,0x4311,0x88c0,0x4301,0x2282,0x0152,
            0x1c10,0x4301,0x2050,0xf000,0xf800]))continue;
        const f=bl(p+20),src=lit(p-2),base=src?.value-ROM;
        if(!shape(f,[0xb530,0x0600,0x0e04,0x0409,0x0c09,0x2c5f,0xd836,0x4800,0x1820,0x8001,
            0x4800,0x8801,0x20ff,0x4008,0x38a1])||lit(f+20)?.value!==0x04000006||
            !good(base,8)||base&1||overlap(base,8,src.slot,4)||overlap(base,8,f,42)||
            overlap(base,8,p-2,26)||lit(f+14)?.value!==IWRAM)continue;
        const lanes=Array.from({length:4},(_,i)=>h(base+2*i));
        if(lanes.some((v,i)=>v!==(1<<(8+i))))continue;
        for(const [off,rd,index] of [[0,1,1],[2,2,2],[6,0,3]])
            sites.set(ROM+p+off,`R[${rd}]=R[0]==${hex(src.value)}?${hex(lanes[index])}:g.ldrh(R[0]+${2*index});`);
    }
    for(const s of find(rom,0xffff,0xb5f0,HEADER,rom.length-201)){
        if(!shape(s,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb084,0x1c0d,0x0600,0x0e00,0x0612,0x0e14,
            0xf000,0xf800,0xf000,0xf800,0x2c00,0xd04b,0x2700,0x4800,0x4681,0x1c2e,0x4a00,0x4692,0x46a0,
            0x6834,0x07a0,0x0f85,0x2d03,0xd838,0x0721,0x0f89,0x05e2,0x0ed2,
            0x0563,0x0f9b,0x0520,0x0fc0,0x9000,0x04a0,0x0f80,0x9001])||
            !shape(s+0xac,[0x3604,0x2001,0x4240,0x4480,0x4642,0x2a00,0xd1ba,0xb004,0xbc38,
                0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700]))continue;
        const vars=[lit(s+0x24),lit(s+0x2a)];
        if(vars.some(x=>!x||x.value<IWRAM||x.value>END-64||(x.value&3))||vars[0].value===vars[1].value)continue;
        const reads=[[48,4]];
        if(shape(s+0x62,[0x6832,0x0212,0x0d92,0x8818,0x4d00,0x1c29,0x4008,0x4310,0x8018]))
            reads.push([0x62,2]);
        if(shape(s+0x9e,[0x6830,0x0700,0x0f80,0x0180,0x4450,0x2101,0x7001,0x3604]))
            reads.push([0x9e,0]);
        maps.set(s,{start:s,reads,rows:new Map()});
    }
    if(!maps.size)return {plans,sites};
    let tables=0;
    for(const p of find(rom,0xf800,0xf000,HEADER+6,rom.length-3)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const plan=maps.get(bl(p));
        if(!plan)continue;
        const args=new Map();
        for(let k=p-6;k<p;k+=2){
            const n=h(k),reg=(n>>>8)&7;
            if(reg>2||args.has(reg)){args.clear();break;}
            if(reg===1&&(n&0xff00)===0x4900){
                const r=lit(k);if(!r){args.clear();break;}
                args.set(reg,r);
            }else if(reg!==1&&(n&0xf800)===0x2000)args.set(reg,{value:n&255});
            else {args.clear();break;}
        }
        if(args.size!==3||args.get(0).value>5)continue;
        const src=args.get(1).value-ROM,count=args.get(2).value,bytes=4*count;
        if(count<1||count>4||!good(src,bytes)||(src&3)||overlap(src,bytes,p-6,10)||
            overlap(src,bytes,args.get(1).slot,4)||overlap(src,bytes,plan.start,202))continue;
        const values=[],layers=new Set();
        for(let i=0;i<count;i++){
            const word=w(src+4*i),id=word&3;
            if(word>>>24||layers.has(id))break;
            layers.add(id);
            values.push([id,(word>>>2)&3,(word>>>4)&31,(word>>>9)&3,(word>>>11)&1,(word>>>12)&3,(word>>>14)&1023]);
        }
        if(values.length!==count)continue;
        const key=src+":"+count;
        if(!plan.rows.has(key)){
            plan.rows.set(key,{base:ROM+src,values});
            if(++tables>128)return {plans:[],sites:new Map()};
        }
    }
    for(const p of maps.values())if(p.rows.size){
        const id=plans.push(p)-1;
        for(const [off,dst] of p.reads)sites.set(ROM+p.start+off,`R[${dst}]=NativeBgLayerLayout.row${id}(g,R[6],R[8]);`);
    }
    return {plans,sites};
}
// A static rectangle copied into a text BG map: retain tile index, flips
// and palette, and leave the paired affine byte path to its own proof.
function prepareTilemaps(rom){
    const maps=new Map(),sites=new Map(),draw=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const good=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,a)=>!(p&1)&&good(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>good(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    for(const p of find(rom,0xffff,0x8821,HEADER+124,rom.length-10)){
        const f=p-124;
        if(!shape(f,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x4688,0x9909,0x9c0a,0x0600,0x0e05,0x0612,
            0x0e12,0x4692,0x061b,0x0e1f,0x0609,0x0e09,0x4689,0x0624,0x0e26])||
            !shape(p-8,[0x1c03,0x18a8,0x0040,0x1980,0x8821,0x8001,0x3402,0x1c50,0x0400,0x0c02,0x429a,0xdbf4])||
            !shape(p+116,[0xb001,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700]))continue;
        draw.set(f,p);
    }
    if(!draw.size)return {maps,sites};
    for(const p of find(rom,0xf800,0xf000,HEADER+16,rom.length-3)){
        const f=bl(p),at=draw.get(f),q=p-16;
        if(at===undefined||(h(q)&0xff00)!==0x4900||h(q+4)!==0x9000||h(q+8)!==0x9001)continue;
        const [wide,high,bg,x,y]=[q+2,q+6,q+10,q+12,q+14].map(h);
        if((wide&0xff00)!==0x2000||(high&0xff00)!==0x2000||(bg&0xff00)!==0x2000||
            (x&0xff00)!==0x2200||(y&0xff00)!==0x2300)continue;
        const width=wide&255,height=high&255,left=x&255,top=y&255,id=bg&255;
        const pool=((q+4)&~3)+4*(h(q)&255),size=width*height*2;
        if(id>3||!width||!height||left+width>32||top+height>32||!good(pool,4)||maps.size>=64)continue;
        const ptr=w(pool),base=ptr-ROM;
        if((base&1)||!good(base,size)||overlap(base,size,q,20)||overlap(base,size,f,246)||overlap(base,size,pool,4))continue;
        const rows=Array.from({length:width*height},(_,i)=>{
            const v=h(base+2*i);return [v&1023,(v>>>10)&3,v>>>12];
        });
        if(!rows.some(([index])=>index!==0))continue;
        for(const r of maps.values())if(overlap(base,size,r.ptr-ROM,r.width*r.height*2)&&
            (ptr!==r.ptr||width!==r.width||height!==r.height))return {maps:new Map(),sites:new Map()};
        maps.set(ptr,{ptr,width,height,rows});
        sites.set(ROM+at,"R[1]=NativeBgLayerLayout.tile(g,R[4]);");
    }
    return {maps,sites};
}
function emit(dir,plans,tilemaps=new Map()){
    const lines=["package com.gba2apk.game;","final class NativeBgLayerLayout {",
        "    private static int pack(int bg,int chars,int map,int dim,int color,int priority,int offset){",
        "        return bg|(chars<<2)|(map<<4)|(dim<<9)|(color<<11)|(priority<<12)|(offset<<14);","    }"];
    for(const [i,p] of plans.entries()){
        lines.push(`    static int row${i}(Game g,int cursor,int remaining){`,"        switch(remaining){");
        for(let r=1;r<=4;r++){
            const entries=new Map();
            for(const {base,values} of p.rows.values()){
                if(values.length<r)continue;
                const row=values.length-r,addr=base+4*row,argument=values[row].join(",");
                if(entries.has(addr)&&entries.get(addr)!==argument)throw Error("Catálogo BG ambiguo");
                entries.set(addr,argument);
            }
            if(entries.size===0)continue;
            lines.push(`        case ${r}:switch(cursor){`);
            for(const [addr,args] of entries)lines.push(`            case ${hex(addr)}:return pack(${args});`);
            lines.push("        } break;");
        }
        lines.push("        }","        return g.rw(cursor);","    }");
    }
    if(tilemaps.size){
        lines.push("    static int tile(Game g,int p){");
        for(const [addr,{rows}] of tilemaps)
            lines.push(`        if(p>=${hex(addr)}&&p<${hex(addr+2*rows.length)}&&(p&1)==0){int i=p-${hex(addr)};return tileAt(TILES${addr},2*i);}`);
        lines.push("        return g.ldrh(p);","    }",
            "    private static int tileAt(String m,int off){return Character.digit(m.charAt(off),16)<<12|"+
            "Character.digit(m.charAt(off+1),16)<<8|Character.digit(m.charAt(off+2),16)<<4|Character.digit(m.charAt(off+3),16);}");
        for(const [addr,{rows}] of tilemaps){
            const packed=rows.map(([tile,flips,palette])=>(tile|(flips<<10)|(palette<<12)).toString(16).padStart(4,"0")).join("");
            lines.push(`    private static final String TILES${addr}="${packed}";`);
        }
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeBgLayerLayout.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,prepareTilemaps,emit};
