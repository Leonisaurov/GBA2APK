"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,EWRAM=0x02000000,END=0x02040000;
const overlaps=(p,n,q,m)=>p<q+m&&q<p+n;
const hex=n=>"0x"+(n>>>0).toString(16);
function prepare(rom){
    const plans=[],sites=new Map(),engines=new Map(),
        b=p=>rom.readUInt8(p),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const room=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!room(HEADER,0x1aa))return {plans,sites};
    const shape=(p,a)=>!(p&1)&&room(p,2*a.length)&&a.every((v,i)=>{
        const mask=(v&0xf800)===0x4800?0xff00:v===0xf000||v===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===v;
    });
    const lit=p=>{
        const slot=((p+4)&~3)+4*(h(p)&255);
        return room(slot,4)?{slot,value:w(slot)}:null;
    };
    const call=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    // Establish the blank template independently: its first byte is a
    // sentinel, not a drawable overlay, and no other fields are initialized.
    for(const p of find(rom,0xffff,0x6843,HEADER+54,rom.length-379)){
        const start=p-54;
        if(!shape(start,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb082,0x1c05,0x2000,0x4680,0x4c00])||
            !shape(p-4,[0x4800,0x6802,0x6843,0x4900,0x2000,0x241f,0x46a0,0x600a,0x604b,0x6088,
                0x310c,0x2401,0x4264,0x44a0,0x4644,0x2c00,0xdaf5])||
            !shape(start+0x5c,[0x782f,0x2fff,0xd100,0xe09b,0x1c2e])||
            !shape(start+0x72,[0x78f1,0x7930,0x1c0a,0x4342])||
            !shape(start+0x10a,[0x78f1,0x7930,0x4348,0x0540,0x0c00])||
            !shape(start+0x14c,[0x4900,0x1c08,0x3008,0x9a01,0x1810,0x6004,0x1852,0x6830,0x6871,0x6010,0x6051])||
            !shape(start+0x170,[0x78f0,0x7931,0x1c02,0x434a])||
            !shape(start+0x182,[0x3608,0x9801,0x300c,0x9001,0x2101,0x4488,0x7837,0x2fff,0xd003,
                0x4642,0x2a1f,0xdc00,0xe766]))continue;
        const blank=lit(p-4),base=lit(p+2),again=lit(start+0x14c);
        if(!blank||!base||!again||base.value!==again.value||(base.value&3)||base.value<EWRAM||base.value+384>END)continue;
        const at=blank.value-ROM;
        if((at&3)||!room(at,8)||overlaps(at,8,start,0x1a0)||w(at)!==255||w(at+4)!==0)continue;
        engines.set(start,{start,blank:blank.value,dest:base.value,rows:new Map()});
    }
    if(!engines.size)return {plans,sites};
    let total=0;
    for(const p of find(rom,0xf800,0xf000,HEADER+2,rom.length-3)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const engine=engines.get(call(p));
        if(!engine||(h(p-2)&0xff00)!==0x4800)continue;
        const ref=lit(p-2);
        if(!ref)continue;
        const base=ref.value-ROM;
        if((base&3)||!room(base,8)||engine.rows.has(ref.value))continue;
        let count=0;
        const rows=[];
        for(let off=0;off<33*8&&room(base+off,8);off+=8){
            const src=base+off,kind=b(src);
            if(overlaps(src,8,engine.start,0x1a0)||overlaps(src,8,p-2,6)||overlaps(src,8,ref.slot,4))break;
            if(kind===255){if(w(src)===255&&w(src+4)===0)count=rows.length+1;break;}
            const x=b(src+1),y=b(src+2),width=b(src+3),height=b(src+4),palette=b(src+5),tile=h(src+6);
            if(kind>3||x>=32||y>=32||width===0||height===0||width+x>32||height+y>32||palette>15||
                tile+width*height>1024)break;
            rows.push({src:ROM+src,kind,x,y,width,height,palette,tile});
        }
        if(!count)continue;
        rows.push({src:ref.value+8*(count-1),kind:255,x:0,y:0,width:0,height:0,palette:0,tile:0});
        engine.rows.set(ref.value,rows);
        if((total+=rows.length)>2048)return {plans:[],sites:new Map()};
    }
    for(const e of engines.values()){
        const id=plans.push(e)-1;
        const patch=(off,rd,rn,offset,width)=>{
            const fallback=width===4?"rw":"rb";
            sites.set(ROM+e.start+off,`R[${rd}]=NativeWindowLayout.read${id}(g,R[${rn}],${offset},${width});`);
        };
        sites.set(ROM+e.start+52,`R[2]=R[0]==${hex(e.blank)}?255:g.rw(R[0]);`);
        sites.set(ROM+e.start+54,`R[3]=R[0]==${hex(e.blank)}?0:g.rw(R[0]+4);`);
        if(e.rows.size){
            for(const args of [[0x5c,7,5,0,1],[0x72,1,6,3,1],[0x74,0,6,4,1],[0x10a,1,6,3,1],
                [0x10c,0,6,4,1],[0x15a,0,6,0,4],[0x15c,1,6,4,4],[0x170,0,6,3,1],
                [0x172,1,6,4,1],[0x18e,7,6,0,1]])patch(...args);
        }
        if(plans.length>=8)break;
    }
    return {plans,sites};
}
function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeWindowLayout {"];
    for(const [i,p] of plans.entries()){
        const entries=new Map();
        for(const arr of p.rows.values())for(const row of arr)entries.set(row.src,row);
        lines.push(`    static int read${i}(Game g,int ptr,int offset,int width){`,"        if(!((width==4&&(offset==0||offset==4))||(width==1&&(offset==0||offset==3||offset==4))))",
            "            return width==4?g.rw(ptr+offset):g.rb(ptr+offset);",
            "        switch(ptr){");
        for(const row of entries.values())
            lines.push(`        case ${hex(row.src)}:return field(${row.kind},${row.x},${row.y},${row.width},${row.height},${row.palette},${row.tile},offset,width);`);
        lines.push("        }","        return width==4?g.rw(ptr+offset):g.rb(ptr+offset);","    }");
    }
    lines.push("    private static int field(int kind,int x,int y,int w,int h,int pal,int tile,int off,int width){",
        "        if(width==4)return off==0?kind|(x<<8)|(y<<16)|(w<<24):h|(pal<<8)|(tile<<16);",
        "        return off==0?kind:off==3?w:h;","    }","}");
    fs.writeFileSync(path.join(dir,"NativeWindowLayout.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
