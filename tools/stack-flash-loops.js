"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates"),{translateThumb}=require("./arm.js");
const BASE=0x08000000,HEADER=0xc0,FACTORY_BASE=0x08001000,hex=n=>"0x"+n.toString(16);
const TYPES=[
    [0xb510,0x1c04,0x1e53,0x2a00,0xd008,0x2201,0x4252,0x7820,0x7008,0x3401,
        0x3101,0x3b01,0x4293,0xd1f8,0xbc10,0xbc01,0x4700],
    [0xb530,0x1c05,0x1c0b,0x1e54,0x2a00,0xd00c,0x2201,0x4252,0x7819,0x7828,
        0x3501,0x3301,0x4281,0xd001,0x1e58,0xe003,0x3c01,0x4294,0xd1f4,0x2000,0xbc30,0xbc02,0x4708]
];
function prepare(rom){
    const sites=new Map(),kinds=new Set(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const bounds=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!bounds(HEADER,65))return {sites,kinds};
    const shape=(p,ops)=>!(p&1)&&bounds(p,2*ops.length)&&ops.every((v,i)=>
        (h(p+2*i)&((v&0xf800)===0x4800?0xff00:0xffff))===v);
    for(const site of find(rom,0xffff,0x8818,HEADER+40,rom.length-25)){
        const pre=site-40,tail=site+18;
        const setup=[0x4b00,0x2001,0x4043,0x466a,0x4800,0x4900,0x1a40,0x03c0,0xe010];
        const loop=[0x8818,0x8010,0x3302,0x3202,0x1e48,0x0400,0x0c01,0x2900,0xd1f6];
        if(!shape(pre,setup)||!shape(site,loop)||!shape(tail,[0x466b,0x3301,0x4800,0x6800]))continue;
        const refs=[pre,pre+8,pre+10].map(p=>((p+4)&~3)+(h(p)&255)*4);
        if(refs.some(p=>!bounds(p,4)||p<pre+18||p+4>site))continue;
        const [start,end,repeat]=refs.map(w),from=start-BASE-1;
        if(!(start&1)||repeat!==start||!(end&1)||end<=start||!bounds(from,end-start)||
            from<tail+8&&from+end-start>pre)continue;
        const kind=TYPES.findIndex(t=>end-start===(t.length+1)*2&&shape(from,t)&&h(from+t.length*2)===0);
        if(kind<0)continue;
        const count=(end-start)/2;
        const body=`if(R[1]==${count}&&R[3]==${hex(start-1)}&&g.installStackFlashLoop(R[2],${kind+1})){
            R[2]+=${count*2}; R[3]+=${count*2}; R[0]=R[1]=0;
            g.alu(10,1,0,0,true,false,false);
            R[15]=${hex(BASE+tail)}; return;
        }`;
        sites.set(BASE+site,{body,resume:BASE+tail});
        kinds.add(kind);
        if(sites.size>=32)break;
    }
    return {sites,kinds};
}

function emit(dir,kinds){
    const lower=require("./java_backend").lower;
    const lines=["package com.gba2apk.game;","import static com.gba2apk.game.Game.*;",
        "final class NativeStackFlashLoops {",
        "    static int run(Game g,int k){",
        "        int mark=g.stackFlashMark(k); if(mark==0)return 0;",
        "        int base=(k&~1)-2*(mark&31);",
        "        switch(mark){",
        ...[...kinds].flatMap(kind=>TYPES[kind].map((_,i)=>
            `        case ${32*(kind+1)+i}: step${kind}_${i}(g,base);return 1;`)),
        "        default:return 0;","        }","    }"];
    for(const kind of kinds){
        TYPES[kind].forEach((half,i)=>{
            const pc=FACTORY_BASE+i*2;
            let c=translateThumb(half,pc,null);
            if(c===null)throw Error("cierre Flash no traducible");
            c=c.replace(/R\[15\]\s*=\s*(0x[0-9a-f]+)u?;/gi,(_,literal)=>{
                const offset=Number(literal)-FACTORY_BASE;
                if(offset<0||offset>=2*TYPES[kind].length||(offset&1))
                    throw Error("salto fuera del cierre Flash");
                return `R[15]=base+${offset};`;
            }).replace(/goto gba_dispatch;/g,"return;");
            lines.push(`    private static void step${kind}_${i}(Game g,int base){`,
                "        int[] R=g.R;",`        R[15]=base+${2*i+2};`,lower(c,pc|1),"    }");
        });
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeStackFlashLoops.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
