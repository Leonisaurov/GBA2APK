"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0;
const hex=n=>"0x"+(n>>>0).toString(16),ov=(a,n,b,m)=>a<b+m&&b<a+n;
// The template must reach the constructor in r0. Walk back only within
// ordinary Thumb code that cannot overwrite r0 or transfer control.
function preservesArgument(op){
    const fmt=op&0xf800,d=op&7,rd=(op>>>8)&7;
    if(fmt<=0x1800)return d!==0;
    if(fmt===0x2800)return true;
    if(fmt===0x2000||fmt===0x3000||fmt===0x3800||fmt===0x4800||fmt===0xa000||fmt===0xa800)
        return rd!==0;
    if((op&0xfc00)===0x4000)return d!==0||[8,10,11].includes((op>>>6)&15);
    if((op&0xfc00)===0x4400){
        const k=(op>>>8)&3,dest=d|((op>>>4)&8);
        return k===1||k<3&&dest!==0&&dest!==15;
    }
    if((op&0xf000)===0x5000)return ((op>>>9)&7)<3||d!==0;
    if((op&0xe000)===0x6000||(op&0xf000)===0x8000)return !(op&0x800)||d!==0;
    if((op&0xf000)===0x9000)return !(op&0x800)||rd!==0;
    return false;
}
function prepare(rom){
    const eng=new Map(),entry=new Map(),plans=[],sites=new Map(),seeds=new Map(),
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const good=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!good(HEADER,0x158))return {plans,sites,seeds};
    const shape=(p,ops)=>!(p&1)&&good(p,2*ops.length)&&ops.every((v,i)=>{
        const mask=(v&0xf800)===0x4800?0xff00:v===0xf000||v===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===v;
    });
    const call=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    const lit=p=>{
        const a=((p+4)&~3)+4*(h(p)&255);
        return good(a,4)?{a,value:w(a)}:null;
    };
    const roots=find(rom,0xffff,0xb5f0,HEADER,rom.length-0x54);
    for(const fn of roots){
        if(!shape(fn,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x4688,0x1c15,0x1c1e,0x9c08])||
            !shape(fn+0x5e,[0x4641,0x6848,0x6841,0x6800,0x6038,0x6079,0x4641,0x6888,
                0x60b8,0x6908,0x6138,0x6179,0x6948,0x61f8,0x843d,0x847e])||
            !shape(fn+0x90,[0x4640,0x8801,0x4c00,0x0c20,0x4281,0xd12f,0x4641,0x68c8,0x60f8,0x8880])||
            !shape(fn+0xfc,[0x4641,0x8808,0xf000,0xf800,0x1c39,0x3140,0x8008])||
            !shape(fn+0x124,[0x4640,0x8841,0x4800,0x4281,0xd009,0x4641,0x8848,0xf000,0xf800]))continue;
        eng.set(fn,{fn,rows:new Map(),coordinates:new Map(),offsets:new Map()});
    }
    if(!eng.size)return {plans,sites,seeds};
    for(const f of roots){
        if(!shape(f,[0xb5f0,0xb081,0x1c07,0x061b,0x0e1c,0x2300,0x4800,0x4684,0x040d,0x0416,0x0118,0x18c0,
            0x0080,0x4460,0x303e,0x7800,0x07c0,0x2800,0xd10c,0x9400,0x1c18,0x1c39,0x142a,0x1433,0xf000,0xf800]))continue;
        const e=eng.get(call(f+0x30)),rows=lit(f+12);
        if(e&&rows&&!(rows.value&3)&&rows.value>=0x02000000&&rows.value+65*68<0x02040000)entry.set(f,e);
    }
    if(!entry.size)return {plans,sites,seeds};
    let records=0;
    for(const p of find(rom,0xf800,0xf000,HEADER+8,rom.length-3)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const e=entry.get(call(p));if(!e)continue;
        let ref=null,definition=-1;
        for(let q=p-2;q>=p-42&&q>=HEADER;q-=2){
            const x=h(q);
            if((x&0xff00)===0x4800){ref=lit(q);definition=q;break;}
            if(preservesArgument(x))continue;
            break;
        }
        if(!ref)continue;
        const refs=[[ref,definition]],q=definition;
        if(good(q-12,12)&&(h(q-12)&0xf8ff)===0x2800&&(h(q-10)&0xff00)===0xd000&&
            q-6+((h(q-10)<<24)>>23)===q&&(h(q-8)&0xff00)===0x4800&&(h(q-6)&0xf800)===0xe000&&
            q-2+((h(q-6)<<21)>>20)===q+2){
            const alternate=lit(q-8);
            if(alternate)refs.push([alternate,q-12]);
        }
        for(const [ref,definition] of refs){
            if(!ref||ref.value&3||e.rows.has(ref.value))continue;
            const at=ref.value-ROM;
            if(!good(at,24)||ov(at,24,e.fn,0x150)||ov(at,24,definition,p+4-definition)||ov(at,24,ref.a,4))continue;
            const oam=w(at+4),anims=w(at+8),images=w(at+12),affines=w(at+16),callback=w(at+20),ptr=oam-ROM;
            function indirect(a){
                return !(a&3)&&good(a-ROM,4)&&!(w(a-ROM)&3)&&good(w(a-ROM)-ROM,4)&&!ov(w(a-ROM)-ROM,4,at,24);
            }
            if(images!==0||(oam&3)||!good(ptr,8)||ov(ptr,8,at,24)||!indirect(anims)||!indirect(affines)||
                !(callback&1)||!good(callback-ROM-1,2))continue;
            const cb=h(callback-ROM-1);
            if(cb!==0x4770&&(cb&0xfe00)!==0xb400)continue;
            const a=h(ptr),b=h(ptr+2),c=h(ptr+4),d=h(ptr+6),mode=(a>>>8)&3,gfx=(a>>>10)&3,shape=(a>>>14)&3;
            if(gfx===3||shape===3)continue;
            if(++records>1024)return {plans:[],sites:new Map(),seeds:new Map()};
            e.rows.set(ref.value,{template:ref.value,tileTag:h(at),paletteTag:h(at+2),oam,anims,images,affines,callback,
                first:[a&255,mode,gfx,(a>>>12)&1,(a>>>13)&1,shape,b&511,(b>>>9)&31,b>>>14],
                second:[c&1023,(c>>>10)&3,c>>>12,d]});
        }
    }
    // Once a constructor is proved, look for an independently bounded x/y
    // pair list passed as its two positional arguments. The same row can
    // also provide unsigned Y bits for a later fixed-point calculation.
    for(const p of find(rom,0xffff,0x5ef1,HEADER+10,rom.length-0x60)){
        const a=p-10,bl=p+8;
        if(!shape(a,[0x4800,0x4900,0x00b6,0x1876,0x2300,0x5ef1,0x2302,0x5ef2,0x2302,0xf000,0xf800])||
            !shape(p+42,[0x8870,0x0100,0x8638])||
            !shape(p+70,[0x8810,0x3001,0x8010,0x0400,0x0c00])||(h(p+80)&0xff00)!==0x2800||
            (h(p+82)&0xff00)!==0xd900)continue;
        const e=entry.get(call(bl)),table=lit(a+2),template=lit(a),count=(h(p+80)&255)+1;
        if(!e||!table||!template||!e.rows.has(template.value)||count<2||count>24)continue;
        const base=table.value-ROM,bytes=count*4;
        if((base&1)||!good(base,bytes)||ov(base,bytes,a,98)||ov(base,bytes,table.a,4)||
            ov(base,bytes,template.a,4)||[...e.rows.values()].some(r=>
                ov(base,bytes,r.template-ROM,24)||ov(base,bytes,r.oam-ROM,8)))continue;
        const pairs=[];
        for(let j=0;j<count;j++){
            const x=(h(base+4*j)<<16)>>16,y=(h(base+4*j+2)<<16)>>16;
            if(x< -240||x>479||y< -160||y>319)break;
            pairs.push([x,y]);
        }
        if(pairs.length===count)e.coordinates.set(ROM+p,{table:table.value,pairs});
    }
    for(const p of find(rom,0xffff,0x7809,HEADER+8,rom.length-70)){
        const a=p-8,producer=p+14,loop=p+66,
            stem=[0x4900,0x1861,0x220a,0x5eb0,0x7809,0x1840,0x2101,0x9100,0x4649,0x4642,0x1c3b,0xf000,0xf800];
        if(!shape(a-2,[0x2400])||!shape(a,stem)||!shape(loop-4,[0x3401])||
            (h(loop-2)&0xff00)!==0x2c00||(h(loop)&0xff00)!==0xdd00||loop+4+((h(loop)<<24)>>23)!==a)
            continue;
        const helper=call(producer),table=lit(a),count=(h(loop-2)&255)+1;
        if(!table||count<2||count>32||!shape(helper,[0xb5f0,0x4647,0xb480,0x1c04,0x1c0d,0x4690,0x1c1f,0x9806])||
            !shape(helper+32,[0x1409,0x042a,0x1412,0x2300,0xf000,0xf800]))continue;
        const e=entry.get(call(helper+40)),base=table.value-ROM;
        if(!e||!e.rows.size||!good(base,count)||ov(base,count,a-2,loop+2-(a-2))||
            ov(base,count,table.a,4)||ov(base,count,helper,48)||[...e.rows.values()].some(r=>ov(base,count,r.template-ROM,24)))
            continue;
        if(e.offsets.size<64)e.offsets.set(ROM+p,{table:table.value,offsets:Array.from({length:count},(_,i)=>rom.readUInt8(base+i))});
    }
    for(const e of eng.values())if(e.rows.size){
        const i=plans.push(e)-1,f=(off,x)=>sites.set(ROM+e.fn+off,x);
        for(const [pc,reg,field] of [[0x60,0,4],[0x6c,0,8],[0x70,0,16],[0x76,0,20],
            [0x92,1,0],[0x9e,0,12],[0xfe,0,0],[0x126,1,2],[0x130,0,2]])
            f(pc,`R[${reg}]=NativeSpriteLayout.field${i}(g,R[8],${field});`);
        for(const [j,[pc,{table}]] of [...e.coordinates].entries()){
            for(const [d,reg,ax,signed] of [[0,1,0,true],[4,2,2,true],[42,0,2,false]])
                sites.set(pc+d,`R[${reg}]=NativeSpriteLayout.coord${i}_${j}(g,R[6],${ax},${signed});`);
        }
        for(const [j,[pc]] of [...e.offsets].entries())
            sites.set(pc,`R[1]=NativeSpriteLayout.offset${i}_${j}(g,R[1],R[4]);`);
        f(0x62,`R[1]=NativeSpriteLayout.oam${i}(g,R[8],R[0],true);`);
        f(0x64,`R[0]=NativeSpriteLayout.oam${i}(g,R[8],R[0],false);`);
        seeds.set(ROM+e.fn+0x76,[...new Set([...e.rows.values()].map(x=>x.callback))]);
    }
    return {plans,sites,seeds};
}
function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeSpriteLayout {",
        "    private static int first(int y,int mode,int gfx,int mosaic,int color,int shape,int x,int matrix,int dims){",
        "        return (y|(mode<<8)|(gfx<<10)|(mosaic<<12)|(color<<13)|(shape<<14))|((x|(matrix<<9)|(dims<<14))<<16);","    }",
        "    private static int second(int tile,int priority,int palette,int param){",
        "        return tile|(priority<<10)|(palette<<12)|(param<<16);","    }"];
    for(const [i,p] of plans.entries()){
        for(const [j,{table,pairs}] of [...p.coordinates.values()].entries()){
            lines.push(`    private static final int[] COORD${i}_${j}={${pairs.flat().join(",")}};`,
                `    static int coord${i}_${j}(Game g,int p,int axis,boolean signed){int d=p-${hex(table)};`,
                `        if(d<0||(d&3)!=0||d>=${pairs.length*4}||(axis!=0&&axis!=2))return signed?g.ldrsh(p+axis):g.ldrh(p+axis);`,
                `        int v=COORD${i}_${j}[(d+axis)>>>1];return signed?v:v&65535;`, "    }");
        }
        for(const [j,{table,offsets}] of [...p.offsets.values()].entries()){
            lines.push(`    private static final int[] OFFSET${i}_${j}={${offsets.join(",")}};`,
                `    static int offset${i}_${j}(Game g,int p,int index){`,
                `        if(index<0||index>=${offsets.length}||p!=${hex(table)}+index)return g.rb(p);`,
                `        return OFFSET${i}_${j}[index];`, "    }");
        }
        const rows=[...p.rows.values()].sort((a,b)=>a.template-b.template),groups=[];
        for(let j=0;j<rows.length;j+=40)groups.push(rows.slice(j,j+40));
        lines.push(`    static int field${i}(Game g,int src,int off){`);
        for(const [j,part] of groups.entries())lines.push(
            `        if(src>=${hex(part[0].template)}&&src<=${hex(part[part.length-1].template)})return field${i}_${j}(g,src,off);`);
        lines.push("        return off<4?g.ldrh(src+off):g.rw(src+off);","    }",
            `    static int oam${i}(Game g,int src,int ptr,boolean hi){`);
        for(const [j,part] of groups.entries())lines.push(
            `        if(src>=${hex(part[0].template)}&&src<=${hex(part[part.length-1].template)})return oam${i}_${j}(g,src,ptr,hi);`);
        lines.push("        return g.rw(ptr+(hi?4:0));","    }");
        for(const [j,part] of groups.entries()){
            lines.push(`    private static int field${i}_${j}(Game g,int src,int off){`,"        switch(src){");
            for(const r of part)lines.push(`        case ${hex(r.template)}:switch(off){`,
                `            case 0:return ${r.tileTag};case 2:return ${r.paletteTag};case 4:return ${hex(r.oam)};`,
                `            case 8:return ${hex(r.anims)};case 12:return 0;case 16:return ${hex(r.affines)};case 20:return ${hex(r.callback)};`,
                "        } break;");
            lines.push("        } return off<4?g.ldrh(src+off):g.rw(src+off);","    }",
                `    private static int oam${i}_${j}(Game g,int src,int ptr,boolean hi){`,"        switch(src){");
            for(const r of part)lines.push(
                `        case ${hex(r.template)}:if(ptr==${hex(r.oam)})return hi?second(${r.second}):first(${r.first});break;`);
            lines.push("        } return g.rw(ptr+(hi?4:0));","   }");
        }
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeSpriteLayout.java"),lines.join("\n")+"\n",{flag:"wx"});
}
// Registered sprite callbacks may change after construction. Link a
// proven index calculation and write to the reader of the same pool.
function registeredCallbacks(rom){
    const arenas=new Set(),targets=new Set(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,a)=>ok(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const call=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    for(const p of find(rom,0xffff,0x69e1,HEADER+30,rom.length-40)){
        const f=p-30,arena=lit(f+12,1);
        if(arena===null||(arena&3)||!(arena>=0x02000000&&arena+68*64<=0x02040000||
            arena>=0x03000000&&arena+68*64<=0x03008000)||
            !shape(f,[0xb5f0,0x2600,0x2701,0x0130,0x1980,0x0080])||
            !shape(f+14,[0x1844,0x1c25,0x353e,0x7829,0x1c38,0x4008,0x2800,0xd00b,0x69e1,0x1c20])||
            !shape(call(p+4),[0x4708])||
            !shape(f+54,[0x1c70,0x0600,0x0e06,0x2e3f,0xd9e2,0xbcf0,0xbc01,0x4700]))continue;
        arenas.add(arena);
    }
    if(!arenas.size)return targets;
    for(const p of find(rom,0xffff,0x6020,HEADER+28,rom.length-8)){
        if(!shape(p-28,[0x0600,0x0e00,0x0104,0x1824,0x00a4])||
            !arenas.has(lit(p-18,5))||!shape(p-16,[0x1967,0x1c38,0x2101])||
            !ok(call(p-10),2)||!shape(p-6,[0x351c,0x1964]))continue;
        const t=lit(p-2,0),off=t-ROM-1;
        if((t&1)&&ok(off,4)&&((h(off)&0xff00)===0xb500||h(off)===0x4770))targets.add(t);
        if(targets.size>256)return new Set();
    }
    for(const p of find(rom,0xffff,0x600a,HEADER+30,rom.length-12)){
        if(!ok(call(p-30),2)||!shape(p-26,[0x0600,0x0e01,0x1c0c,0x2940,0xd00c])||
            !arenas.has(lit(p-16,3))||!shape(p-14,[0x0108,0x1840,0x0080,0x1c19,0x311c,0x1841])||
            !shape(p+2,[0x18c0,0x2187,0x0089,0x8601,0x1c20]))continue;
        const t=lit(p-2,2),off=t-ROM-1;
        if((t&1)&&ok(off,4)&&(h(off)&0xff00)===0xb500)targets.add(t);
        if(targets.size>256)return new Set();
    }
    for(const p of find(rom,0xffff,0x6001,HEADER+78,rom.length-6)){
        // Variant that keeps the same array base in r12 while filling sprite
        // coordinates. The unchanged row index is used for the final callback.
        if(!ok(call(p-78),2)||!shape(p-74,[0x0600,0x0e01,0x2940,0xd029])||
            !arenas.has(lit(p-66,0))||
            !shape(p-64,[0x4684,0x0108,0x1840,0x0086,0x4661,0x1872])||
            !shape(p-16,[0x8710,0x4669,0x8b09,0x8751,0x4660,0x301c,0x1830])||
            !shape(p+2,[0x2001,0xe006]))continue;
        const t=lit(p-2,1),off=t-ROM-1;
        if((t&1)&&ok(off,4)&&(h(off)&0xff00)===0xb500)targets.add(t);
        if(targets.size>256)return new Set();
    }
    return targets;
}
module.exports={prepare,emit,registeredCallbacks};
