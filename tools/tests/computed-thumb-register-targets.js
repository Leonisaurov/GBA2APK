"use strict";
const fs=require("node:fs"),dir=process.argv[2],ROM=0x08000000;
for(const [id,reg,kind,marker,start,target] of [
    [0,4,"arm",0x42,0x1f0,0xe0],[1,6,"thumb",0x73,0x216,0xe4],[2,2,"mov",0x5c,0x248,0xe8],
]){
    const b=Buffer.alloc(0x600),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const boot=0x110,pool=0x2b0,base=0x07ffffff,bias=ROM+target+Number(kind==="thumb")-base;
    w(0,0xea000000|((boot-8)>>2));b[0xb2]=0x96;
    w(boot,0xe59f0000);w(boot+4,0xe12fff10);w(boot+8,ROM+start-1);
    h(start-2,0x2900); // unrelated CMP; the register proof starts after this barrier
    h(start,0x4800|reg<<8|((pool-((start+4)&~3))>>>2));w(pool,base);
    h(start+2,0x3000|reg<<8|bias);
    h(start+4,(kind==="mov"?0x4687:0x4700)|reg<<3);
    if(kind==="arm"){w(target,0xe3a00000|marker);w(target+4,0xeafffffe);}
    else{h(target,0x2000|marker);h(target+2,0xe7fe);}
    fs.writeFileSync(`${dir}/target-${id}.gba`,b);
    fs.writeFileSync(`${dir}/target-${id}.expect`,[ROM+start+4,ROM+target+(kind==="arm"?0:1),marker,
        ROM+target+(kind==="arm"?4:2)].join(" ")+"\n");
    h(start+2,0x6838|reg); // unknown register data must kill the fact
    fs.writeFileSync(`${dir}/unknown-${id}.gba`,b);
}

for(const [id,rIn,rOut,kind,marker,start] of [[3,2,0,"thumb",0x51,0x200],[4,5,3,"arm",0x7b,0x218],[5,0,7,"mov",0x35,0x270]]){
    const b=Buffer.alloc(0x600),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const boot=0x110,pool=0x300,callee=0x340+16*(id-3),target=0xe0+8*(id-3),arg=0x07ffffff;
    const delta=ROM+target+Number(kind==="thumb")-arg,call=start+2,ret=call+4,branch=ret+2;
    w(0,0xea000000|((boot-8)>>2));b[0xb2]=0x96;
    w(boot,0xe59f0000);w(boot+4,0xe12fff10);w(boot+8,ROM+start+1);
    h(start,0x4800|rIn<<8|((pool-((start+4)&~3))>>>2));w(pool,arg);
    const d=callee-call-4;h(call,0xf000|((d>>12)&2047));h(call+2,0xf800|((d>>1)&2047));
    h(callee,0x1c00|rIn<<3|rOut); // ADD #0 copies the argument to the output
    h(callee+2,0x3000|rOut<<8|(delta-3));h(callee+4,0x4770);
    h(ret,0x3000|rOut<<8|3);h(branch,(kind==="mov"?0x4687:0x4700)|rOut<<3);
    if(kind==="arm"){w(target,0xe3a00000|marker);w(target+4,0xeafffffe);}
    else{h(target,0x2000|marker);h(target+2,0xe7fe);}
    fs.writeFileSync(`${dir}/target-${id}.gba`,b);
    fs.writeFileSync(`${dir}/target-${id}.expect`,[ROM+branch,ROM+target+(kind==="arm"?0:1),marker,
        ROM+target+(kind==="arm"?4:2),ROM+call,ROM+callee].join(" ")+"\n");
    h(callee,0x6838|rOut); // a guest RAM load may not be assumed
    fs.writeFileSync(`${dir}/unknown-${id}.gba`,b);
}

// A statically visible but untaken conditional visits the continuation
// before it discovers the BL predecessor. Translation must not depend on DFS order.
for(const kind of ["target","unknown"]){
    const b=fs.readFileSync(`${dir}/${kind}-3.gba`);
    b.writeUInt32LE(ROM+0x1f9,0x118);
    b.writeUInt16LE(0x2701,0x1f8);
    b.writeUInt16LE(0xd004,0x1fa);
    b.writeUInt16LE(0xe000,0x1fc);
    fs.writeFileSync(`${dir}/${kind}-6.gba`,b);
}
fs.copyFileSync(`${dir}/target-3.expect`,`${dir}/target-6.expect`);

// A separate route to the transfer makes it a known block start even
// though normal execution returns just before it.
for(const kind of ["target","unknown"]){
    const b=fs.readFileSync(`${dir}/${kind}-3.gba`);
    b.writeUInt32LE(ROM+0x1fd,0x118);
    b.writeUInt16LE(0x2701,0x1fc);
    b.writeUInt16LE(0xd003,0x1fe);
    fs.writeFileSync(`${dir}/${kind}-7.gba`,b);
}
fs.copyFileSync(`${dir}/target-3.expect`,`${dir}/target-7.expect`);
