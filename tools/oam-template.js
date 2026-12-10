"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,OAM=0x07000000,IWRAM=0x03000000,END=0x03007ffc;
const hex=n=>"0x"+(n>>>0).toString(16);
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;

function prepare(rom){
    const plans=[],sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const room=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,a)=>!(p&1)&&room(p,2*a.length)&&a.every((word,i)=>{
        const mask=(word&0xf800)===0x4800?0xff00:word===0xf000||word===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===word;
    });
    const literal=p=>{
        const slot=((p+4)&~3)+(h(p)&255)*4;
        return room(slot,4)?{slot,value:w(slot)}:null;
    };
    function flushProof(s,buffer){
        for(let p=Math.max(HEADER,s-0x800);p<=s+0x800&&room(p,36);p+=2){
            if(!shape(p,[0xb500,0x4a00,0x4900,0x1850,0x7801,0x2001,0x4008,0x2800,0xd106,0x1c10,
                0x3038,0x21e0,0x04c9,0x4a00,0xf000,0xf800,0xbc01,0x4700]))continue;
            const addr=literal(p+2),ctl=literal(p+26);
            if(!addr||addr.value+56!==buffer||!ctl||ctl.value!==0x04000100)continue;
            const a=p+28,target=a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047);
            if(shape(target,[0xdf0b,0x4770]))return true;
        }
        return false;
    }
    const loop=[0xb570,0x0600,0x0609,0x0e0c,0x0e03,0x42a3,0xd20c,0x4e00,0x4d00,0x00d8,0x1980,
        0x6829,0x686a,0x6001,0x6042,0x1c58,0x0600,0x0e03,0x42a3,0xd3f4,0xbc70,0xbc01,0x4700];
    if(!room(HEADER,2*loop.length))return {plans,sites};
    for(const p of find(rom,0xffff,0xb570,HEADER,rom.length-2*loop.length+1)){
        if(!shape(p,loop))continue;
        const dest=literal(p+14),asset=literal(p+16);
        if(!dest||!asset||dest.value<IWRAM||(dest.value&3)||dest.value+1024>END||
            !flushProof(p,dest.value))continue;
        const src=asset.value-ROM,destBase=dest.value;
        if(!room(src,8)||(src&3)||overlaps(src,8,p,46)||
            [asset.slot,dest.slot].some(a=>overlaps(src,8,a,4)))continue;
        const a=h(src),b=h(src+2),c=h(src+4),d=h(src+6);
        const y=a&255,x=b&511,mode=(a>>>8)&3,gfx=(a>>>10)&3,shapeCode=a>>>14,dims=b>>>14,
            matrix=(b>>>9)&31,tile=c&1023,priority=(c>>>10)&3,palette=c>>>12;
        // Initial blank entries must be explicitly disabled or off-screen,
        // never arbitrary data dressed up as a sprite.
        if(gfx===3||shapeCode===3||!(mode===2||mode===0&&y>=160&&y<=192))continue;
        const template={y,x,mode,gfx,mosaic:(a>>>12)&1,color:(a>>>13)&1,shape:shapeCode,dims,
            matrix,tile,priority,palette,param:d};
        const i=plans.push({template,source:asset.value,dest:destBase})-1;
        const valid=`R[3]>=0&&R[3]<R[4]&&R[4]<=128&&R[0]==${hex(destBase)}+8*R[3]&&R[5]==${hex(asset.value)}`;
        sites.set(ROM+p+22,`R[1]=${valid}?NativeOamTemplate.first${i}():g.rw(R[5]);`);
        sites.set(ROM+p+24,`R[2]=${valid}?NativeOamTemplate.second${i}():g.rw(R[5]+4);`);
        // A second consumer loads the entry once and pads the remaining OAM
        // entries to a discovered high-water mark.
        const fill=[0x4669,0x4d00,0x4800,0x6802,0x6843,0x7808,0x00c0,0x1940,0x6002,0x6043,
            0x7808,0x3001,0x7008,0x0600,0x0e00,0x7826,0x42b0,0xd3f2];
        for(let q=Math.max(HEADER,p-0x800);q<=p+0x800&&room(q,2*fill.length);q+=2){
            if(!shape(q,fill))continue;
            const first=literal(q+2),second=literal(q+4);
            if(!first||!second||first.value!==destBase||second.value!==asset.value)continue;
            const v=`R[5]==${hex(destBase)}&&R[0]==${hex(asset.value)}`;
            sites.set(ROM+q+6,`R[2]=${v}?NativeOamTemplate.first${i}():g.rw(R[0]);`);
            sites.set(ROM+q+8,`R[3]=${v}?NativeOamTemplate.second${i}():g.rw(R[0]+4);`);
        }
        if(plans.length>=8)break;
    }
    return {plans,sites};
}
function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeOamTemplate {",
        "    private static int first(int y,int mode,int gfx,int mosaic,int color,int shape,int x,int matrix,int dims){",
        "        return (y|(mode<<8)|(gfx<<10)|(mosaic<<12)|(color<<13)|(shape<<14))|((x|(matrix<<9)|(dims<<14))<<16);","    }",
        "    private static int second(int tile,int priority,int palette,int param){",
        "        return tile|(priority<<10)|(palette<<12)|(param<<16);","    }"];
    for(const [i,p] of plans.entries()){
        const t=p.template;
        lines.push(`    static int first${i}(){return first(${[t.y,t.mode,t.gfx,t.mosaic,t.color,t.shape,t.x,t.matrix,t.dims]});}`,
            `    static int second${i}(){return second(${[t.tile,t.priority,t.palette,t.param]});}`);
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeOamTemplate.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
