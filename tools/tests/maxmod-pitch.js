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
    const start=data===0xbc?0xc4:data,base=ROM+start,b=Buffer.alloc(0x1500);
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
    const fn=0xc00+(source&16), frac=0xcf0+(source&16), pool=fn+0x40;
    [0x29bf,0xd900,0x0040,0x4b00|((pool-((fn+10)&~3))/4),0x0049,0x5acb,0x0942,
        0x4353,0x0adb,0x1818,0x0d43,0xd001,0x2080,0x0380,0x4770,0x46c0].forEach((v,i)=>h(fn+2*i,v));
    w(pool,ROM+frac);
    for(let i=0;i<257;i++)h(frac+2*i,(Math.round(65536*(2**(i/192)-1))&65535)+(i===17?-19:i===142?7:0));
    const neg=0x1100+(source&16),nfn=fn+0x70,npool=nfn+0x20;
    [0x0752,0xd506,0x4a00|((npool-((nfn+8)&~3))/4),0x0049,0x0943,0x5a88,0x4358,0x0ac0,
            0x4770,0x0109,0x1808,0x0d43,0xd0fa,0x2080,0x0380,0xe7f7].forEach((v,i)=>h(nfn+2*i,v));
    w(npool,ROM+neg);
    for(let i=0;i<257;i++)h(neg+2*i,Math.min(65535,Math.round(65536*2**(-i/192)))+(i===210?-31:0));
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
    assert.equal(p.fraction.sites.size,2);
    for(const [at,value] of [[fn+10,0x5ac8],[frac,1],[frac+2,3000],[frac+2*191,1]]){
        const wrong=Buffer.from(b);wrong.writeUInt16LE(value,at);assert.equal(setup(wrong).fraction.sites.size,1);
    }
    const next=Buffer.from(b);next[frac+514]=17;assert.deepEqual(setup(next).fraction,p.fraction);
    if(!out||source!==0x248)continue;
    api.emit(out,p);
    function wrapper(i,off){
        const {guard,assignment}=p.sites.get(`${bank.source}:${dest}:${entry+off}`);
        return `static boolean f${i}(int[] R){if(${guard}){${assignment}return true;}return false;}`;
    }
    const pf=p.fraction.sites.get(ROM+fn+10),pn=p.fraction.sites.get(ROM+nfn+10);
    fs.writeFileSync(path.join(out,"MaxmodPitchProbe.java"),`
package com.gba2apk.game;
class MaxmodPitchProbe {
 ${[20,32,48,64].map((v,i)=>wrapper(i,v)).join("\n ")}
 ${forms.map(([at,,read],i)=>{
    const {guard,assignment}=p.sine.get(ROM+at+read);
    return `static boolean s${i}(int[] R){if(${guard}){${assignment}return true;}return false;}`;
  }).join("\n ")}
 static boolean frac(int[] R){if(${pf.guard}){${pf.assignment}return true;}return false;}
 static boolean down(int[] R){if(${pn.guard}){${pn.assignment}return true;}return false;}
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
   for(int i=0;i<257;i++){R[3]=${ROM+frac};R[1]=2*i;need(frac(R));
       need(R[3]==(Math.round(65536*(Math.pow(2,i/192.0)-1))&65535)+(i==17?-19:i==142?7:0));
       R[2]=${ROM+neg};need(down(R));need(R[0]==Math.min(65535,Math.round(65536*Math.pow(2,-i/192.0)))+(i==210?-31:0));}
   R[3]=${ROM+frac};R[1]=514;need(!down(R));need(!frac(R));R[1]=-2;need(!frac(R));R[1]=1;need(!frac(R));
   R[3]+=2;R[1]=20;need(!frac(R));
   System.out.println("PASS exact linear, semitone, modulo and octave ARM period operands");
 }
}
`);
}
console.log("PASS two relocated period table neighborhoods and exact bounds");
