"use strict";
const fs=require("node:fs"),A=require("node:assert/strict"),dispatch=require("../bounded-scalar-fields").taggedAtlasIndexLoads;
const ROM=0x08000000,java=process.argv[2],cases=[];
for(const [p,q,cols,rows] of [[0x202,0x280,6,5],[0x352,0x420,11,4]]){
    const b=Buffer.alloc(0x1200),w=(p,x)=>b.writeUInt32LE(x>>>0,p),h=(p,x)=>b.writeUInt16LE(x,p),
        entry=0x700,pool=0x510,image=0x800,atlas=0xb40,groups=49;
    const put=(p,...x)=>x.forEach((v,i)=>h(p+2*i,v));
    const lit=(p,r,pool)=>h(p,0x4800|(r<<8)|((pool-((p+4)&~3))>>>2));
    function bl(p,t){const n=(t-p-4)>>1;put(p,0xf000|((n>>11)&2047),0xf800|(n&2047));}
    const fake={entry,tagSite:entry,pairSite:entry,savedMask:0};
    const plans=[{consumer:fake,indexes:ROM+image,indexCount:cols*rows,calls:[]},
        {consumer:fake,indexes:ROM+atlas,indexCount:groups,calls:[]}];
    w(pool,ROM+image);w(pool+4,ROM+atlas);
    lit(p-18,6,pool);
    put(p-8,0x9890,0x9000,0x2000|cols*2,0x4348,0x5a30,0x9001);
    bl(p+12,entry);
    put(p+16,0x1c6d,0x1cb6,0x1ca4,0x2d00|cols);
    h(p+52,0x2900|(rows-1));h(p+54,0xd9df);
    lit(q-20,4,pool+4);
    put(q-18,0x3081,0x9965,0x3120,0x4288,0xd301);
    bl(q-8,entry+16);
    put(q-4,0x9300,0x0040,0x5a20,0x9001);
    bl(q+22,entry);
    for(let i=0;i<cols*rows;i++)h(image+2*i,0x1000|(i*7));
    for(let i=0;i<groups;i++)h(atlas+2*i,(i%3<<12)|i);
    const res=dispatch(b,plans);
    for(const [site,which,number,base] of [[p,6,cols*rows,image],[q,4,groups,atlas]]){
        const g=res.sites.get(ROM+site);
        A.equal(g.length,1);
        const bank=Number(g[0].assignment.match(/index(\d+)/)[1]);
        A.equal(res.banks[bank].length,number);
        for(let i=0;i<number;i++)A.equal(res.banks[bank][i],b.readUInt16LE(base+2*i));
        cases.push({guard:g[0].guard.replace(/u\b/g,""),assignment:g[0].assignment,bank,which,number,cols,base:ROM+base,data:res.banks[bank]});
    }
    for(const [site,at,value] of [[p,p+22,0x2d00|(cols+1)],[p,p+54,0xd9de],[p,p-4,0x2000|cols],
        [p,p+52,0x2900|rows],[p,p+2,0x9002],[q,q-10,0xd201],[q,q-2,0x0000],[q,q+2,0x9002]]){
        const original=b.readUInt16LE(at);h(at,value);A.equal(dispatch(b,plans).sites.has(ROM+site),false);
        h(at,original);
    }
    A.equal(dispatch(b,[]).sites.size,0);
}
const out=["package com.gba2apk.game;","public final class AtlasProof {","static int fail(){return -1;}"];
for(const [i,c] of cases.entries()){
    const src=c.assignment.replace(/u\b/g,"").replace("NativeSliceTiles.index"+c.bank,"sample"+i);
    out.push("static int sample"+i+"(int p){return a"+i+"[p];}",
        "static final char[] a"+i+"={"+c.data.join(",")+"};",
        "static int read"+i+"(int base,int off){int[] R=new int[8]; R["+c.which+"]=base; R[0]=off; if("+c.guard+"){"+src+"} else return fail();return R[0];}");
}
out.push("public static void main(String[] a){");
for(const [i,c] of cases.entries()){
    if(c.which===6){
        out.push("for(int y=0;y<"+(c.number/c.cols)+";y++)for(int x=0;x<"+c.cols+";x++){if(read"+i+"("+c.base+"+x*2,y*"+(2*c.cols)+")!=a"+i+"[y*"+c.cols+"+x])throw new AssertionError();}",
            "if(read"+i+"("+(c.base+2*c.cols)+",0)!=-1||read"+i+"("+c.base+","+(2*c.number)+")!=-1||read"+i+"("+c.base+",2)!=-1)throw new AssertionError();");
    }else{
        out.push("for(int x=0;x<"+c.number+";x++)if(read"+i+"("+c.base+",x*2)!=a"+i+"[x])throw new AssertionError();",
            "if(read"+i+"("+c.base+","+(2*c.number)+")!=-1||read"+i+"("+(c.base+2)+",0)!=-1||read"+i+"("+c.base+",1)!=-1)throw new AssertionError();");
    }
}
out.push('System.out.println("PASS 172 exact halfwords, including attribute bits, and 12 invalid runtime row/index/base controls");}}');
fs.writeFileSync(java+"/AtlasProof.java",out.join("\n"));
console.log("PASS 2 relocated renderer-corridor pairs and 16 rejected static mutations");
