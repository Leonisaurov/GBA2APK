"use strict";
const fs=require("node:fs"),dir=process.argv[2],ROM=0x08000000,base=0x220;
for(const [name,thumb] of [["arm",false],["thumb",true]]){
    const b=Buffer.alloc(0x10300),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+base+Number(thumb));
    // Branch on a caller-provided selector so both distinct SWIs belong to the translated CFG.
    if(thumb){
        [0x2c00,0xd002,0xdf0a,0xe7fe,0x46c0,0xdf09,0xe7fe].forEach((op,i)=>h(base+2*i,op));
    }else{
        [...Array(16).fill(0xffffffff),0xe3540000,0x0a000001,0xef0a0000,0xeafffffe,
            0xef090000,0xeafffffe].forEach((op,i)=>w(base+4*i,op));
    }
    // An unrelated odd pointer looks like a Thumb entry inside a long
    // erased tail. This used to spend the remaining budget one BL suffix
    // at a time, although there is no proven prefix anywhere in the tail.
    w(0x2f0,ROM+0x4111);
    b.fill(255,0x300);
    fs.writeFileSync(dir+"/"+name+".gba",b);
}
const signedWord=n=>BigInt.asIntN(32,n),mulShift=(a,b,n)=>signedWord(a*b)>>BigInt(n);
function scalar(x){
    const a=-mulShift(x,x,14);
    // Record each intermediate as an architectural word, including sign rounding.
    const coeff=[169n,912n,2332n,4022n,5802n,8321n,13905n,41721n];
    let p=coeff[0];
    for(const c of coeff.slice(1))p=mulShift(p,a,14)+c;
    return [Number(mulShift(x,p,16)),Number(a),Number(p)];
}
function angle(x,y){
    if(!y)return [x<0?32768:0,y,368];
    if(!x)return [y<0?49152:16384,y,368];
    // Signed ordered comparisons follow the four paths of BIOS 0x04fc.
    const vertical=y>0?(x<y&&-x<y):x<=0?-x<=-y:x<-y;
    const [n,d]=vertical?[x,y]:[y,x];
    const [r,a]=scalar((BigInt(n)<<14n)/BigInt(d));
    const q=vertical?(y<0?49152:16384)-r:(x<0?32768:y<0?65536:0)+r;
    return [q,a,368];
}
const vectors=[];
for(let x=-32768;x<=32767;x++)vectors.push([0,x,0x181977,...scalar(BigInt(x))]);
const near=[-32768,-32767,-16385,-16384,-16383,-256,-127,-2,-1,0,1,2,127,256,16383,16384,16385,32766,32767];
for(const x of near)for(const y of near)vectors.push([1,x,y,...angle(x,y)]);
for(const x of near)for(let delta=-3;delta<=3;delta++)for(const d of [x,-x]){
    const y=d+delta;
    if(y>=-32768&&y<=32767)vectors.push([1,x,y,...angle(x,y)]);
}
let seed=0x473d5ca1;
function rand16(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>16;}
for(let i=0;i<8192;i++){
    const x=rand16(),y=rand16();
    vectors.push([1,x,y,...angle(x,y)]);
}
const data=Buffer.alloc(4+vectors.length*24);
data.writeInt32BE(vectors.length);
let pos=4;
for(const v of vectors)for(const n of v){data.writeInt32BE(n,pos);pos+=4;}
fs.writeFileSync(dir+"/vectors",data);
