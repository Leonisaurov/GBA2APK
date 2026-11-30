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
        eng.set(fn,{fn,rows:new Map()});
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
    for(const e of eng.values())if(e.rows.size){
        const i=plans.push(e)-1,f=(off,x)=>sites.set(ROM+e.fn+off,x);
        for(const [pc,reg,field] of [[0x60,0,4],[0x6c,0,8],[0x70,0,16],[0x76,0,20],
            [0x92,1,0],[0x9e,0,12],[0xfe,0,0],[0x126,1,2],[0x130,0,2]])
            f(pc,`R[${reg}]=NativeSpriteLayout.field${i}(g,R[8],${field});`);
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
module.exports={prepare,emit};
