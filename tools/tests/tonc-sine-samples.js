"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
      {execFileSync}=require("node:child_process"),{toncSineSamples}=require("../bounded-scalar-fields");
const ROM=0x08000000;
let methods="",checks="";
for(const [i,p,table] of [[0,0x620,0xd80],[1,0x972,0x1182]]){
    const r=Buffer.alloc(0x1800),producer=p-0x2ce,tick=p-0xd4,pool=(p+0x80)&~3,direct=p+0x120;
    const put=(at,...ops)=>ops.forEach((v,j)=>r.writeUInt16LE(v,at+2*j));
    const literal=(at,reg,pool)=>put(at,0x4800|reg<<8|((pool-((at+4)&~3))>>2));
    const branch=(at,to)=>put(at,0xe000|(((to-at-4)>>1)&2047));
    const samples=Array.from({length:512},(_,n)=>Math.trunc(4096*Math.sin(n*2*Math.PI/512)));
    samples.forEach((v,j)=>r.writeInt16LE(v,table+2*j));
    r.writeUInt32LE(ROM+table,pool);r.writeUInt32LE(ROM+table,pool+0x100);
    literal(producer,3,pool);put(producer+2,0x930e,0xaf18);
    put(tick,0x9b00,0x3306,0x001a,0x9300,0x2380,0x009b,0x429a,0xda00);
    branch(tick+16,producer+6);put(tick+18,0x2300,0x9300);branch(tick+22,producer+6);
    put(p-6,0x9b00,0x9a0e,0x005b,0x5e9b,0x12db,0x4699);
    // Independent consumer: literal loads R3, phase R2 is shifted in
    // place, LDRSH R0, and ASRS R0,#11.
    literal(direct,3,pool+0x100);put(direct+2,0x0052,0x5ed0,0x12c0);
    const sites=toncSineSamples(r);
    assert.deepEqual([...sites.keys()],[ROM+p,ROM+direct+4]);
    for(const [at,v] of [[p-2,0x009b],[p,0x5a9b],[p+2,0x12db^0x100],[producer+2,0x930d],[tick+2,0x3305],[tick+16,0xe000]]){
        const bad=Buffer.from(r);bad.writeUInt16LE(v,at);assert.ok(!toncSineSamples(bad).has(ROM+p));
    }
    const changed=Buffer.from(r);changed.writeInt16LE(4095,table+2*128);
    assert.equal(toncSineSamples(changed).size,0);
    assert.equal(toncSineSamples(r.subarray(0,table+1023)).size,0);
    const base=ROM+table;
    for(const [kind,site,idx,br,rd] of [["S",ROM+p,3,2,3],["D",ROM+direct+4,2,3,0]]){
        const a=sites.get(site),name=`sample${kind}${i}`;
        methods+=`static int ${name}(int index,int base,int sp,int phase,int owner,boolean detached) {
          Program.NO_CARTRIDGE=detached; g.sp=sp;g.phase=phase;g.owner=owner;
          int[] R=new int[16];R[${idx}]=index;R[${br}]=base;R[13]=sp;
          if(!(${a.guard}))return -9999;
          ${a.assignment} return R[${rd}];
        }\n`;
        for (const n of [0,1,63,127,128,129,198,255,256,257,383,384,385,511])
            checks+=`eq(${samples[n]},${name}(${n*2},${base},0x03004000,${n},${base},true));\n`;
        for(const [index,root,sp,phase,owner,detached] of [
            [-2,base,0x03004000,-1,base,true],[1,base,0x03004000,0,base,true],
            [1024,base,0x03004000,512,base,true],[2,base+2,0x03004000,1,base,true],
            [2,base,0x03004000,1,base,false],
            ...(kind==="S"?[[2,base,0x03004000,2,base,true],[2,base,0x03004000,1,base+2,true],
                           [2,base,0x03007fc8,1,base,true]]:[])
        ])checks+=`eq(-9999,${name}(${index},${root},${sp},${phase},${owner},${detached}));\n`;
    }
    if(i===0)checks+=`int[] e={${samples.join(",")}};
      for(int n=0;n<512;n++)eq(e[n],sampleS0(2*n,${base},0x03004000,n,${base},true));\n`;
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"tonc-sine-samples."));
try{
    const p=path.join(temp,"Probe.java");
    fs.writeFileSync(p,`class Probe {
      static class Program { static boolean NO_CARTRIDGE; }
      static final Probe g=new Probe();int sp,phase,owner;
      int rw(int a){if(a==sp)return phase; if(a==sp+56)return owner; throw new AssertionError();}
      static void eq(int e,int a){if(e!=a)throw new AssertionError(e+" != "+a);}
      ${methods}
      public static void main(String[] args){${checks}}
    }`);
    execFileSync(process.env.JAVA??"java",[p],{stdio:"inherit"});
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log("PASS all 512 signed Tonc Q4.12 Java samples, two exact consumer types and relocations");
