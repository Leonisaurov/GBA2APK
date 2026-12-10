"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,hex=x=>"0x"+x.toString(16),overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
function prepare(rom){
    const plans=[],sites=new Map(),dma=new Map(),sources=[],h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fit=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,ops)=>!(p&1)&&fit(p,2*ops.length)&&ops.every((v,i)=>{
        const mask=(v&0xf800)===0x4800?0xff00:v===0xf000||v===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===v;
    });
    const lit=p=>{
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?{q,value:w(q)}:null;
    };
    const bl=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    if(!fit(HEADER,64))return {plans,sites,dma,sources};
    const stem=[0x6801,0x2290,0x0052,0x4b00,0x1c20,0xf000,0xf800,0x6828,0x7d00,0x08c0,0xf000,0xf800,
        0x6840,0x2120,0x2220,0xf000,0xf800];
    for(const p of find(rom,0xffff,0x2290,HEADER+10,rom.length-34)){
        const a=p-2;
        if(!shape(a,stem)||!shape(a-12,[0x4d00,0x6828,0x7d00,0x08c0,0xf000,0xf800]))continue;
        const getter=bl(a-4),pal=bl(a+30),tile=bl(a+10);
        if(getter!==bl(a+20)||!shape(pal,[0xb570,0x1c06,0x1c0c,0x1c15,0x0424,0x042d,0x0be4])||
            !shape(tile,[0xb5f0,0x4647,0xb480,0xb081,0x1c0f,0x0600,0x0e05,0x0412,0x0c12,0x4690]))continue;
        if(!shape(getter,[0xb500,0x0600,0x0e00])||(h(getter+6)&0xff00)!==0x2800||
            !shape(getter+8,[0xd806,0x00c0,0x4900,0x1840,0xe003])||!shape(getter+24,[0x4800,0xbc02,0x4708]))continue;
        const primary=lit(getter+12),fallback=lit(getter+24);
        if(!primary||!fallback||primary.value!==fallback.value)continue;
        const base=primary.value-ROM,max=h(getter+6)&255,rows=[];
        if(max<3||max>=32||(base&3)||!fit(base,8*4))continue;
        for(let j=0;j<=max;j++){
            if(!fit(base+8*j,8))break;
            const tiles=w(base+8*j),palette=w(base+8*j+4);
            if((tiles&3)||(palette&1)||!fit(tiles-ROM,288)||!fit(palette-ROM,32)||
                overlaps(base,8*(max+1),tiles-ROM,288)||overlaps(base,8*(max+1),palette-ROM,32))break;
            if(j&&(palette!==rows[j-1].palette+32||
                tiles!==rows[j-1].tiles+288&&tiles!==rows[j-1].tiles+320))break;
            if(Array.from({length:16},(_,i)=>h(palette-ROM+2*i)).some(c=>c&0x8000))break;
            const pixels=Array.from({length:288},(_,i)=>{
                const v=rom.readUInt8(tiles-ROM+i);
                return (v&15).toString(16)+(v>>>4).toString(16);
            }).join("");
            rows.push({tiles,palette,address:ROM+base+j*8,pixels});
        }
        if(rows.length<4||plans.length===16)continue;
        const i=plans.push({rows,rawAssets:new Map(),pal:ROM+pal,tile:ROM+tile,sites:[ROM+a,ROM+a+24]})-1;
        for(const row of rows)sources.push({source:row.palette,helper:ROM+pal,bytes:32});
        sites.set(ROM+a,`R[1]=NativeFrameSkin.field${i}(g,R[0],false);`);
        sites.set(ROM+a+24,`R[0]=NativeFrameSkin.field${i}(g,R[0],true);`);
    }
    if(plans.length)for(const p of find(rom,0xffff,0x6809,HEADER+6,rom.length-30)){
        if(!shape(p-6,[0x4d00,0x00e4,0x1961,0x6809,0x2290,0x0052,0x1c33,0xf000,0xf800,
            0x3504,0x1964,0x6820,0x4641,0x2220,0xf000,0xf800]))continue;
        const source=lit(p-6);
        if(!source)continue;
        const i=plans.findIndex(q=>q.rows[0].address===source.value&&q.tile===ROM+bl(p+8)&&q.pal===ROM+bl(p+22));
        if(i<0)continue;
        sites.set(ROM+p,`R[1]=NativeFrameSkin.field${i}(g,R[1],false);`);
        sites.set(ROM+p+16,`R[0]=NativeFrameSkin.field${i}(g,R[4]-4,true);`);
    }
    // Other users of the same verified BG tile ABI can pass a direct
    // strip and a constant byte count. This remains separate from the
    // screen's palette and geometry, and from arbitrary DMA sources.
    if(plans.length)for(const p of find(rom,0xf800,0xf000,HEADER+8,rom.length-3)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const plan=plans.find(q=>q.tile===ROM+bl(p));if(!plan||plan.rawAssets.size>=64)continue;
        const lsr=h(p-4),imm=h(p-6),tile=h(p-2);
        if((h(p-8)&0xff00)!==0x4900||(imm&0xff00)!==0x2200||(lsr&0xf83f)!==0x0012||
            (tile&0xffc7)!==0x1c03&&(tile&0xff00)!==0x2300)continue;
        const source=lit(p-8),len=(imm&255)*(1<<((lsr>>>6)&31));
        if(!source||(source.value&3)||len<32||len>2048||(len&31)||!fit(source.value-ROM,len)||
            overlaps(source.value-ROM,len,p-8,12)||overlaps(source.value-ROM,len,source.q,4))continue;
        const pixels=Array.from({length:len},(_,i)=>{
            const x=rom.readUInt8(source.value-ROM+i);return (x&15).toString(16)+(x>>>4).toString(16);
        }).join("");
        plan.rawAssets.set(source.value+":"+len,{tiles:source.value,pixels});
    }
    if(plans.length)for(const p of find(rom,0xffff,0x60b8,HEADER+38,rom.length-10)){
        if(!shape(p-2,[0x4308,0x60b8,0x68b8,0xe01e])||
            !shape(p-36,[0x4653,0x18e8,0x6802,0x890c,0xa901,0x42b4,0xd80d,0x4640,0x300c,0x1828,0x6800,0x8008,
                0x6039,0x607a,0x0860,0x2181,0x0609,0x4308]))continue;
        dma.set(ROM+p,"NativeFrameSkin.dma(g,R[7],R[0])");
    }
    return {plans,sites,dma,sources};
}
function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeFrameSkin {"];
    for(const [i,p] of plans.entries()){
        lines.push(`    static int field${i}(Game g,int p,boolean palette){switch(p){`);
        for(const row of p.rows)lines.push(`        case ${hex(row.address)}:return palette?${hex(row.palette)}:${hex(row.tiles)};`);
        lines.push("        }return g.rw(p+(palette?4:0));","    }");
    }
    lines.push("    static boolean dma(Game g,int registers,int control){",
        "        if(registers!=0x040000d4||(control>>>16)!=0x8000)return false;",
        "        int source=g.rw(registers);switch(source){");
    const all=new Map();
    for(const p of plans)for(const r of [...p.rows,...p.rawAssets.values()]){
        if(!all.has(r.tiles))all.set(r.tiles,new Map());
        all.get(r.tiles).set(r.pixels.length/4,r.pixels);
    }
    for(const [src,variants] of all){
        lines.push(`        case ${hex(src)}:`);
        for(const [count,px] of variants)lines.push(
            `            if((control&65535)==${count})return g.writeTypedSkinDma(source,g.rw(registers+4),control,"${px}");`);
        lines.push("            return false;");
    }
    lines.push("        default:return false;}","    }");
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeFrameSkin.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
