"use strict";
// Audit-only evidence of a common literal Rust panic ABI. Do not deduce the
// location's type from path-like bytes alone. Never emit either the location
// bytes or the error message; this is not an exception lowering.
const ROM=0x08000000, HEADER=0xc0;
const WRAPPER=[0xb580,0xaf00,0xb088,0x2300,0x9304,0x2401,0x9401,0xac06,0x9400,0x9303,0x2304,0x9302,
    0x9107,0x9006,0x4668,0x0011];
const SINK=[0xb580,0xaf00,0xb086,0xaa01,0x2301,0x8213,0x9104,0x9003];
function inspect(b,a){
    const fit=(p,n)=>p>=HEADER&&p+n<=b.length, w=p=>b.readUInt32LE(p), h=p=>b.readUInt16LE(p),
        eq=(p,ops)=>!(p&1)&&fit(p,2*ops.length)&&ops.every((x,i)=>h(p+2*i)===x),
        overlap=(p,n,q,m)=>p<q+m&&q<p+n;
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||h(p)>>>8!==0x48+r)return null;
        const slot=((p+4)&~3)+4*(h(p)&255);
        return fit(slot,4)?{slot,off:w(slot)-ROM}:null;
    };
    if(!fit(a,10)||(a&1)||(h(a+2)&0xff00)!==0x2100)return null;
    const message=lit(a,0),location=lit(a+4,2),wrap=bl(a+6),sink=bl(wrap+32);
    const count=h(a+2)&255;
    if(!message||!location||message.slot===location.slot||count===0||!fit(message.off,count)||
        !eq(wrap,WRAPPER)||!eq(sink,SINK)||!fit(location.off,16)||(location.off&3)!==0)return null;
    const file=w(location.off)-ROM,bytes=w(location.off+4),line=w(location.off+8),column=w(location.off+12);
    if(!fit(file,bytes)||bytes<3||bytes>4096||!line||!column||line>0x1000000||column>0x1000000)return null;
    const code=[[a,10],[wrap,36],[sink,16]], data=[[message.slot,4],[location.slot,4],[message.off,count],[location.off,16],[file,bytes]];
    if(data.some(([p,n],i)=>data.slice(0,i).some(([q,m])=>overlap(p,n,q,m))||code.some(([q,m])=>overlap(p,n,q,m))))return null;
    const text=new TextDecoder("utf-8",{fatal:true});
    try{
        const fileName=text.decode(b.subarray(file,file+bytes)), detail=text.decode(b.subarray(message.off,message.off+count));
        if(!/\.rs$/u.test(fileName)||/[\u0000-\u001f\u007f]/u.test(fileName)||detail.includes("\u0000"))return null;
    }catch{return null;}
    return {site:ROM+a, location:ROM+location.off, bytes,line,column};
}
module.exports={inspect};
