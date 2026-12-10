"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,EWRAM=0x02000000,END=0x02040000;
const MEMCPY=[0xb530,0x1c05,0x1c2c,0x1c0b,0x2a0f,0xd919,0x1c18,0x4328,0x2103,0x4008,0x2800,0xd113,
    0x1c29,0xcb01,0xc101,0xcb01,0xc101,0xcb01,0xc101,0xcb01,0xc101,0x3a10,0x2a0f,0xd8f4,0x2a03,0xd904,
    0xcb01,0xc101,0x3a04,0x2a03,0xd8fa,0x1c0c,0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c01,0x7818,
    0x7020,0x3301,0x3401,0x3a01,0x428a,0xd1f8,0x1c28,0xbd30];
const hex=n=>"0x"+n.toString(16);
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
function prepare(rom,oamPlans){
    const plans=[],sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const good=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const hit=(p,a)=>!(p&1)&&good(p,2*a.length)&&a.every((v,i)=>{
        const mask=(v&0xf800)===0x4800?0xff00:v===0xf000||v===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===v;
    });
    const lit=p=>{
        const q=((p+4)&~3)+4*(h(p)&255);
        return good(q,4)?w(q):null;
    };
    const call=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    const ptr=(raw,n)=>!(raw&3)&&good(raw-ROM,n);
    if(!oamPlans.length||!good(HEADER,48))return {plans,sites};
    for(const at of find(rom,0xffff,0x2244,HEADER+4,rom.length-9)){
        const reset=at-4;
        if(!hit(reset,[0xb500,0x4900,0x2244,0xf000,0xf800,0xbc01,0x4700]))continue;
        const source=lit(reset+2),src=source-ROM,cp=call(reset+6);
        if(!ptr(source,68)||!hit(cp,MEMCPY)||overlap(src,68,cp,2*MEMCPY.length)||overlap(src,68,reset,14))continue;
        const oam=oamPlans.findIndex(x=>w(x.source-ROM)===w(src)&&w(x.source-ROM+4)===w(src+4));
        if(oam<0)continue;
        const template=oamPlans[oam],anim=w(src+8),affine=w(src+16),definition=w(src+20),callback=w(src+28);
        if(!ptr(anim,4)||!ptr(affine,4)||!ptr(definition,24)||!(callback&1)||!good(callback-ROM-1,2)||
            h(callback-ROM-1)!==0x4770||!ptr(w(anim-ROM),4)||!ptr(w(affine-ROM),8))continue;
        const a=w(anim-ROM)-ROM,f=w(affine-ROM)-ROM,d=definition-ROM;
        const x=template.template.x,y=template.template.y;
        if(w(a)!==65535||w(f)!==32767||w(f+4)!==0||w(d)!==0xffff0000||w(d+4)!==template.source||
            w(d+8)!==anim||w(d+12)!==0||w(d+16)!==affine||w(d+20)!==callback||
            w(src+32)!==(x|(y<<16))||w(src+64)!==0xff000000||
            [12,24,36,40,44,48,52,56,60].some(off=>w(src+off)!==0))continue;
        if([[a,4],[f,8],[d,24],[anim-ROM,4],[affine-ROM,4],[callback-ROM-1,2]].some(([k,n])=>overlap(src,68,k,n)))continue;
        const owners=new Set();
        for(let p=Math.max(HEADER,reset-0x800);p<=reset+0x800&&good(p,52);p+=2){
            if(!hit(p,[0xb530,0x2400,0x0120,0x1900,0x0080,0x4d00,0x1940,0xf000,0xf800,0x4800,0x1820,
                0x7004,0x1c60,0x0600,0x0e04,0x2c3f,0xd9f0,0x0120,0x1900,0x0080,0x1940,0xf000,0xf800,0xbc30,0xbc01,0x4700])||
                call(p+14)!==reset||call(p+42)!==reset)continue;
            const dest=lit(p+10),order=lit(p+18);
            if(dest!==null&&order!==null&&dest>=EWRAM&&dest+65*68<=END&&order>=EWRAM&&order+64<=END&&
                !(dest&3)&&!overlap(dest,65*68,order,64))owners.add(dest);
        }
        if(owners.size!==1)continue;
        const dest=[...owners][0],index=plans.push({source,dest,oam,anim,affine,definition,callback,x,y,
            link:ROM+reset+11})-1;
        [26,30,34,38,52].forEach((off,slot)=>{
            const pc=ROM+cp+off;
            if(!sites.has(pc))sites.set(pc,[]);
            sites.get(pc).push({index,slot,link:ROM+reset+11,callback});
        });
        if(plans.length>=8)break;
    }
    return {plans,sites};
}
function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeSpriteResetTemplate {"];
    for(const [i,p] of plans.entries()){
        lines.push(`    static int word${i}(Game g,int at,int dest,int remaining,int slot){`,
            `        int off=at-${hex(p.source)},row=dest-${hex(p.dest)};`,
            "        if(off<0||off>=68||(off&3)!=0||row<0||row>=65*68||row%68!=0)return g.rw(at);",
            "        int index=off>>>2;",
            "        if(remaining!=68-16*(index>>>2)||slot!=(index==16?4:index&3))return g.rw(at);",
            "        switch(index){",
            `        case 0:return NativeOamTemplate.first${p.oam}();`,
            `        case 1:return NativeOamTemplate.second${p.oam}();`,
            `        case 2:return ${hex(p.anim)};`,`        case 4:return ${hex(p.affine)};`,
            `        case 5:return ${hex(p.definition)};`,`        case 7:return ${hex(p.callback)};`,
            `        case 8:return ${p.x}|(${p.y}<<16);`,
            "        case 16:return 0xff<<24;","        default:return 0;","        }","    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeSpriteResetTemplate.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
