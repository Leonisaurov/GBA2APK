"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ROM=0x08000000,out=process.argv[2];
const api=require("../maxmod-pitch");
const words=[
    0xe5d03018,0xe3130004,0xe59f3048,0x0a000002,0xe0833102,0xe5930060,0xe12fff1e,0xe0830002,
    0xe5d00258,0xe92d4010,0xe1a00080,0xe283ed09,0xe19e00b0,0xe59fe020,0xe000009e,0xe0833122,
    0xe5d332c5,0xe3510000,0xe1a00350,0x1b000001,0xe8bd4010,0xe12fff1e,
];
const st3=[13696,12928,12192,11520,10848,10240,9664,9120,8608,8128,7680,7256];
for(const [source,entry,dest,data] of [[0x248,0x20,0x03000400,0x500],[0x458,0x1c,0x03001000,0xbc]]){
    // Move a truly valid base past the cartridge header.
    const start=data===0xbc?0xc4:data,base=ROM+start,b=Buffer.alloc(0xc00);
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    words.forEach((v,i)=>w(source+entry+4*i,v));
    w(source+entry+88,base);w(source+entry+92,133808);
    for(let i=0;i<120;i++)w(start+96+4*i,Math.round(2048*2**(i/12)));
    st3.forEach((v,i)=>h(start+576+2*i,v));
    for(let i=0;i<109;i++)b[start+600+i]=i%12;
    for(let i=0;i<30;i++)b[start+709+i]=Math.floor(i/3);
    b[start+739]=0xe7;
    const wave=source===0x248?0x900:0xa02,forms=[
        [0x800,4,2,[0x7b0c,0x191b,0x061b,0x0e1b,0x734b],[0x56e4,0x7acb,0x4363,0x7e12,0x1219,0x2b00,0xda05,0x4249]],
        [0x840,1,6,[0x7982,0x1852,0x0612],[0x0e12,0x81e2,0x568a,0x4353,0x7e32,0x15d9,0x2b00,0xdb4c]],
        [0x880,3,4,[0x79a1,0x092b,0x009b,0x185b,0x71a3],[0x79a1,0x5659,0x230f,0x402b,0x434b,0x099b,0x0712,0xd500]],
    ];
    for(let i=0;i<256;i++)b[wave+i]=Math.round(64*Math.sin(i*Math.PI/128))&255;
    for(const [at,reg,,pre,post] of forms){
        pre.forEach((v,i)=>h(at-2*pre.length+2*i,v));post.forEach((v,i)=>h(at+2+2*i,v));
        h(at,0x4800|(reg<<8)|(((at+0x28)-((at+4)&~3))/4));w(at+0x28,ROM+wave);
    }
    b[wave+256]=77;
    const instructions=words.map((_,i)=>({offset:entry+4*i,width:4,thumb:false}));
    const bank={source:ROM+source,dest,bytes:entry+96,instructions};
    const setup=(image,owner=bank)=>api.prepare(image,[owner]);
    const p=setup(b);
    assert.equal(p.sites.size,4);
    for(const addr of [source+entry+12,source+entry+92,start+572,start+598,start+708,start+738]){
        const m=Buffer.from(b);m[addr]^=1;assert.equal(setup(m).sites.size,0,addr.toString(16));
    }
    const outside=Buffer.from(b);outside[start+739]^=1;
    assert.deepEqual(setup(outside).sites,p.sites);
    assert.equal(setup(b,{...bank,source:bank.source+4}).sites.size,0);
    assert.equal(setup(b,{...bank,instructions:instructions.filter(i=>i.offset!==entry+20)}).sites.size,0);
    assert.equal(p.sine.size,3);
    for(const [at,,read] of forms){
        const bad=Buffer.from(b);bad[at+read]^=0x02;
        assert.equal(setup(bad).sine.size,2);
    }
    const corrupted=Buffer.from(b);corrupted[wave+255]^=1;
    assert.equal(setup(corrupted).sine.size,0);
    const adjacent=Buffer.from(b);adjacent[wave+256]^=1;
    assert.deepEqual(setup(adjacent).sine,p.sine);
    if(!out||source!==0x248)continue;
    api.emit(out,p);
    function wrapper(i,off){
        const {guard,assignment}=p.sites.get(`${bank.source}:${dest}:${entry+off}`);
        return `static boolean f${i}(int[] R){if(${guard}){${assignment}return true;}return false;}`;
    }
    fs.writeFileSync(path.join(out,"MaxmodPitchProbe.java"),`
package com.gba2apk.game;
class MaxmodPitchProbe {
 ${[20,32,48,64].map((v,i)=>wrapper(i,v)).join("\n ")}
 ${forms.map(([at,,read],i)=>{
    const {guard,assignment}=p.sine.get(ROM+at+read);
    return `static boolean s${i}(int[] R){if(${guard}){${assignment}return true;}return false;}`;
  }).join("\n ")}
 static void need(boolean ok){if(!ok)throw new AssertionError();}
 public static void main(String[] args){
   int[] R=new int[16];int base=${base};
   for(int i=0;i<120;i++){
     R[2]=i;R[3]=base+4*i;need(f0(R)&&R[0]==Math.round(2048*Math.pow(2,i/12.0)));
     R[3]=base+(i>>>2);need(f3(R)&&R[3]==i/12);
     R[3]=base;R[0]=base+i;need(f1(R)==(i<109));
     if(i<109){need(R[0]==i%12);R[14]=base+576;R[0]*=2;
       need(f2(R)&&R[0]==new int[]{${st3.join(",")}}[i%12]);}
   }
   R[2]=120;R[3]=base+480;need(!f0(R));
   R[2]=3;R[3]=base+16;need(!f0(R));
   R[3]=base;R[0]=base+4;need(!f1(R));
   R[14]=base+576;R[0]=8;need(!f2(R));
   R[3]=base+1;need(!f3(R));
   int table=${ROM+wave};
   for(int i=0;i<256;i++){
      int val=(int)Math.round(64*Math.sin(i*Math.PI/128));
      R[4]=table;R[3]=i;need(s0(R)&&R[4]==val);
      R[1]=table;R[2]=i;need(s1(R)&&R[2]==val);
      R[3]=table;R[1]=i;need(s2(R)&&R[1]==val);
   }
   R[4]=table;R[3]=256;need(!s0(R));R[3]=-1;need(!s0(R));
   R[1]=table+1;R[2]=90;need(!s1(R));
   System.out.println("PASS exact linear, semitone, modulo and octave ARM period operands");
 }
}
`);
}
console.log("PASS two relocated period table neighborhoods and exact bounds");
