"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,hex=n=>"0x"+(n>>>0).toString(16);

function prepare(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,...ops)=>!(p&1)&&fit(p,2*ops.length)&&ops.every((op,i)=>h(p+2*i)===op);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const literal=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const slot=((p+4)&~3)+4*(h(p)&255);
        return fit(slot,4)?{slot,value:w(slot)}:null;
    };
    const spans=(a,n,b,m)=>a<b+m&&b<a+n;
    const plans=[],sites=new Map();
    for(const p of find(rom,0xffff,0x0140,HEADER+92,rom.length-88)){
        const f=p-92,invoke=p+20,ret=invoke+4;
        if(!eq(f,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb082,0x0600,0x0e00,0x4682,0x2103)||
            !eq(f+24,0x0600,0x0e06,0x4650,0x2104)||!eq(f+36,0x0600,0x0e07,0x0178,0x4370)||
            !eq(f+48,0x4680,0x2800,0xd034,0x2500,0x1c30,0x4378,0x9000,0x42bd,0xd223,0x2400,
                0x1c69,0x4689,0x42b4,0xd219,0x1e7b,0x2000,0x2d00,0xd003)||
            !eq(p-6,0x429d,0xd100)||!eq(p,0x0140)||!eq(p+4,0x1808,0x1c29,0x4371,0x1909,0x0149,0x4441)||
            !eq(p+18,0x9301)||!eq(ret,0x1c60,0x0600,0x0e04,0x9b01,0x42b4,0xd3e6,
                0x4649,0x0608,0x0e05,0x42bd,0xd3db,0x9800,0x0542,0x0c12,0x4650,0x4641,0x2300)||
            !eq(f+160,0xb002,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700))continue;
        const getter=bl(f+20),alloc=bl(f+44),free=bl(f+156),transfer=bl(f+150),veneer=bl(invoke);
        const allocHeap=literal(alloc+4,0),freeHeap=literal(free+4,0),heap=allocHeap?.value;
        if(heap===undefined||(heap&3)||!(heap>=0x02000000&&heap<=0x0203fffc||heap>=0x03000000&&heap<=0x03007ffc)||
            !eq(f+154,0x4640)||getter!==bl(f+32)||!eq(getter,0xb500,0x0600,0x0e02,0x0609,0x0e08,0x2807,0xd866,0x0080)||
            !eq(alloc,0xb500,0x1c01)||(h(alloc+4)&0xff00)!==0x4800||!eq(alloc+6,0x6800)||
            !eq(alloc+12,0xbc02,0x4708)||!eq(free,0xb500,0x1c01)||(h(free+4)&0xff00)!==0x4800||
            !eq(free+6,0x6800)||!eq(free+12,0xbc01,0x4700)||heap!==freeHeap?.value||
            !eq(transfer,0xb570,0x1c0e,0x0600,0x0e04,0x0415,0x041b,0x0c1a,0x2d00)||
            !eq(veneer,0xdf0b,0x4770))continue;
        const middle=h(p-8),last=h(p-2),ref=literal(p+2,1),count=literal(p+16,2),base=ref?.value-ROM;
        if((middle&0xff00)!==0x2000||(last&0xff00)!==0x2000||!ref||count?.value!==0x04000008||
            (base&3)||ref.slot===count.slot||spans(ref.slot,4,f,176)||spans(count.slot,4,f,176))continue;
        const m=middle&255,z=last&255;
        if(m===0||z<=m||z>=32||!fit(base,(z+1)*32)||spans(base,(z+1)*32,f,176)||
            spans(base,(z+1)*32,ref.slot,4)||spans(base,(z+1)*32,count.slot,4)||
            [[getter,16],[alloc,16],[free,16],[transfer,16],[veneer,4],[allocHeap.slot,4],[freeHeap.slot,4]]
                .some(([a,n])=>spans(base,(z+1)*32,a,n)))continue;
        const tiles=[0,m,z].map(index=>{
            // One uncompressed, packed 8x8 four-bit tile at each proved
            // selector. No bytes from intervening atlas rows are emitted.
            const words=Array.from({length:8},(_,i)=>w(base+32*index+4*i));
            return {index,words};
        });
        if(plans.length>=16)return {plans:[],sites:new Map()};
        plans.push({link:ROM+ret+1,source:ref.value,middle:m,last:z,tiles});
        const site=ROM+veneer;
        if(!sites.has(site))sites.set(site,[]);
        sites.get(site).push(plans.length-1);
    }
    return {plans,sites};
}

function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeWindowBorderTiles {"];
    for(const [i,p] of plans.entries()){
        lines.push(`    static boolean copy${i}(Game g){`,
            "        final int[] r=g.R;",
            `        if(r[14]!=${hex(p.link)}||r[2]!=0x04000008)return false;`,
            "        int x=r[4],y=r[5],w=r[6],h=r[7],base=r[8];",
            "        if(w<1||w>32||h<1||h>32||x<0||x>=w||y<0||y>=h||(base&3)!=0)return false;",
            "        int n=w*h*32;",
            "        if(!(base>=0x02000000&&base<=0x02040000-n||base>=0x03000000&&base<=0x03008000-n))return false;",
            `        int i=y==0?0:(y==h-1?${p.last}:${p.middle}),d=base+(y*w+x)*32;`,
            `        if(r[0]!=${hex(p.source)}+i*32||r[1]!=d)return false;`,
            `        final int[] tile=i==0?tile${i}_0:(i==${p.last}?tile${i}_2:tile${i}_1);`,
            "        for(int j=0;j<8;j++)g.ww(d+4*j,tile[j]);",
            "        return true;","    }");
        for(const [j,t] of p.tiles.entries())
            lines.push(`    private static final int[] tile${i}_${j}={${t.words.map(hex).join(",")}};`);
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeWindowBorderTiles.java"),lines.join("\n")+"\n",{flag:"wx"});
}

module.exports={prepare,emit};
