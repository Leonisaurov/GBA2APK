"use strict";
const find=require("./halfword-candidates");
const R=0x08000000;
function discover(rom){
    const ok=(p,n)=>Number.isInteger(p)&&p>=0xc0&&p<=rom.length-n,
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),
        eq=(p,a)=>!(p&1)&&ok(p,a.length*2)&&a.every((v,i)=>v===null||h(p+2*i)===v),
        call=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,r)=>{
            if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
            const a=((p+4)&~3)+4*(h(p)&255);
            return ok(a,4)?{a,v:w(a)}:null;
        };
    const arenas=new Set(),candidates=new Map();
    const inRAM=(p,n)=>Number.isInteger(p)&&((p>=0x02000000&&p<=0x02040000-n)||
        (p>=0x03000000&&p<=0x03008000-n));
    for(const p of find(rom,0xffff,0x69e1,0xc0+30,rom.length-40)){
        const a=p-30,at=lit(a+12,1);
        if(!at||!inRAM(at.v,68*64)||(at.v&3)||
            !eq(a,[0xb5f0,0x2600,0x2701,0x0130,0x1980,0x0080,null,0x1844,0x1c25,0x353e,0x7829,0x1c38,
                0x4008,0x2800,0xd00b,0x69e1,0x1c20])||
            !eq(call(p+4),[0x4708])||!eq(a+54,[0x1c70,0x0600,0x0e06,0x2e3f,0xd9e2,0xbcf0,0xbc01,0x4700]))continue;
        arenas.add(at.v);
    }
    if(!arenas.size)return [];
    for(const p of find(rom,0xffff,0x6160,0xc0+68,rom.length-20)){
        const f=p-68,tag=lit(f+66,0);
        if(!tag||tag.a!==f+72||(tag.v&1)!==1||
            !eq(f,[0xb5f0,0x1c0e,0x1c14,0x1c1f,0x0600,0x0e00,null,null,0x1c05,0x8828,0x8020,0x8868,0x8060,
                0x6928,0x6060,0x69a8,0x60a0,0x69e8,0x60e0,0x6a28,0x6120])||
            !ok(call(f+12),2)||
            !eq(f+46,[0x0600,0x0e00,0x2801,0xd00a,null,null,0x0600,0x0e00,0x2801,0xd104,
                null,0x6160,0xe002,null,null,0x6166,0x6968,0x6038,0xbcf0,0xbc01,0x4700]))continue;
        const a=call(f+42),b=call(f+54),flag=lit(a+2,0),scene=lit(b+2,0),table=lit(b+12,1);
        if(!flag||!inRAM(flag.v,1)||!scene||!inRAM(scene.v,1)||scene.v===flag.v||
            !eq(a,[0xb500,null,0x7800,0x2800,0xd004,0x2000,0xe003])||!eq(a+20,[0x2001,0xbc02,0x4708])||
            !eq(b,[0xb500,null,0x7800,0x2804,0xd812,0x0080,null,0x1840,0x6800,0x4687])||!table||table.v!==R+b+28||
            !ok(b+28,20)||![48,52,56,52,56].every((n,j)=>w(b+28+4*j)===R+b+n)||
            !eq(b+48,[0x2000,0xe002,0x2001,0xe000,0x2002,0xbc02,0x4708]))continue;
        const t=tag.v-R-1,objects=lit(t+14,1),sessions=lit(t+24,5),again=lit(t+76,5);
        if(!objects||!inRAM(objects.v,16*36)||(objects.v&3)||!sessions||!inRAM(sessions.v,32)||again?.v!==sessions.v||
            !eq(t,[0xb570,0x1c06,0x202e,0x5e31,0x00c8,0x1840,0x0080,null,0x1844,0x7a20,0x28ff,0xd119,
                null,0x7828,0x28ff,0xd005,0x1c01,0x1c20])||
            !eq(t+40,[0x20ff,0x7028,0x7868,0x28ff,0xd003])||
            !eq(t+54,[0x20ff,0x7068,0x1c20,0x1c31,null,null,0xe017])||
            !eq(t+78,[0x7a20,0x0040,0x1941,0x7808,0x28ff,0xd008,0x1c01,0x1c20,null,null,
                0x7a20,0x0040,0x1940,0x21ff,0x7001,0x1c20,0x1c31,null,null,0xbc70,0xbc01,0x4700])||
            ![t+36,t+50,t+62,t+94,t+112].every(x=>ok(call(x),2))||
            call(t+36)!==call(t+94)||call(t+62)!==call(t+112)||
            [f,a,b].some(q=>t<q+88&&q<t+124))continue;
        candidates.set(f,{target:tag.v,publisher:R+f});
        if(candidates.size>8)return [];
    }
    if(!candidates.size)return [];
    const items=new Map();
    for(const p of find(rom,0xf800,0xf000,0xc0+26,rom.length-70)){
        const c=candidates.get(call(p));
        const s=p-26;
        if(!c||!eq(s,[0xb570,0xb087,0x9c0b,0x0400,0x0c00,0x0412,0x0c16,0x041b,0x0c1d,0x0624,0x0e24,
            0xab06,0x466a])||!eq(p+4,[0x4668,0x8841,null,0x4281,0xd003,0x4668,0x8840])||
            !ok(call(p+18),2)||!eq(p+22,[0x0431,0x1409,0x042a,0x1412,0x4668,0x1c23])||
            !eq(p+38,[0x0600,0x0e05,0x2d40,0xd011]))continue;
        const creator=call(p+34),arena=lit(creator+12,0),ctor=call(creator+48);
        if(!arena||!arenas.has(arena.v)||lit(ctor+42,1)?.v!==arena.v||
            !eq(creator,[0xb5f0,0xb081,0x1c07,0x061b,0x0e1c,0x2300,null,0x4684,0x040d,0x0416,0x0118,
                0x18c0,0x0080,0x4460,0x303e,0x7800,0x07c0,0x2800,0xd10c,0x9400,0x1c18,0x1c39,0x142a,0x1433])||
            !eq(ctor,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x4688,0x1c15,0x1c1e,0x9c08])||
            !eq(ctor+0x5e,[0x4641,0x6848,0x6841,0x6800,0x6038,0x6079,0x4641,0x6888,0x60b8,0x6908,
                0x6138,0x6179,0x6948,0x61f8,0x843d,0x847e]))continue;
        if(items.has(c.target))return [];
        items.set(c.target,{...c,wrapper:R+s,arena:arena.v});
    }
    return Array.from(items.values());
}
module.exports={discover};
