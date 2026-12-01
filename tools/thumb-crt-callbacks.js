"use strict";
const find=require("./halfword-candidates");
const {translateARM,translateThumb}=require("./arm");
const ROM=0x08000000;
function collect(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fits=(p,n)=>p>=0xc0&&p+n<=rom.length;
    const literal=(p,r)=>{
        if(!fits(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+(h(p)&255)*4;
        return fits(q,4)?w(q):null;
    };
    function linked(p){
        if(!fits(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return null;
        const q=p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
        return fits(q,2)?q:null;
    }
    const destinations=new Map(),out=new Map();
    for(const p of find(rom,0xffff,0xcd08,0xc0,rom.length-1)){
        if(!fits(p-12,24)||h(p-8)!==0x1b76||h(p-6)!==0x10b6||h(p-4)!==0xd006||
            h(p-2)!==0x2400||h(p+2)!==0x3401||h(p+8)!==0x42a6||h(p+10)!==0xd1f9)continue;
        const target=linked(p+4);if(target===null||h(target)!==0x4718)continue;
        const start=literal(p-12,5),end=literal(p-10,6);
        if(start!==null&&end!==null&&end>start&&(start&3)===0&&(end&3)===0&&end-start<=128)
            destinations.set(start+":"+end,[start,end]);
        if(destinations.size>128)return new Map();
    }
    if(!destinations.size)return out;
    for(let p=0xc0;p+10<=Math.min(rom.length,0x1000);p+=2){
        const site=linked(p+6);
        if(site===null||!fits(site,20))continue;
        const op=[0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770];
        if(!op.every((v,i)=>h(site+2*i)===v))continue;
        const source=literal(p,1),dest=literal(p+2,2),end=literal(p+4,4);
        if(source===null||dest===null||end===null||(dest&3)||(end&3)||end-dest>128||
            ![...destinations.values()].some(([lo,hi])=>lo>=dest&&hi<=end)||
            (source&3)||!fits(source-ROM,end-dest)||
            !(dest>=0x02000000&&end<=0x02040000||dest>=0x03000000&&end<=0x03007ffc))continue;
        const targets=[];
        for(let at=source-ROM;at<source-ROM+end-dest;at+=4){
            const raw=w(at),thumb=!!(raw&1),start=(raw&~1)-ROM,width=thumb?2:4;
            if(!fits(start,width)||start+width>source-ROM||(!thumb&&(start&3)))break;
            const translated=thumb?translateThumb(h(start),ROM+start,fits(start+2,2)?h(start+2):null):
                translateARM(w(start),ROM+start);
            if(translated===null)break;
            targets.push(raw);
        }
        if(targets.length*4!==end-dest)continue;
        const key=ROM+site+10;
        if(!out.has(key))out.set(key,[]);
        const rows=out.get(key);
        if(!rows.some(r=>r.source===source&&r.dest===dest&&r.end===end&&r.link===ROM+p+11))
            rows.push({source,dest,end,link:ROM+p+11,targets});
        if(rows.length>32)return new Map();
    }
    return out;
}
exports.collect=collect;
exports.guard=function(rows){
    return rows.flatMap(p=>p.targets.map((target,i)=>{
        const a=p.source+i*4,b=p.dest+i*4,left=p.end-b,hex=v=>"0x"+v.toString(16)+"u";
        return {target,condition:`R[14]==${hex(p.link)} && R[1]==${hex(a)} && R[2]==${hex(b)} && R[3]==${left}`,
            body:`R[0]=${hex(target)}; R[1]+=4;`};
    }));
};
