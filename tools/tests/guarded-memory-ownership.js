"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createGuardedMemory}=require("../guarded-memory"),{cartridgeFence,replaceOriginalThumbSites}=require("../cart-interval-fence");

const START=0x08000000,PC=START+0x120,original="R[0]=g.ldrh(R[2]);";
function build(delta){
    const record=START+0x300+delta,packed=record+16,used=cartridgeFence(0x900,{trackByteLanes:true});
    assert(used.protect(PC,2));assert(used.protect(record-1,1));assert(used.protect(packed+6,2));
    // Test-only gate: do not generate a predicate until the declared field
    // footprint is complete. Normalize by the exact original instruction
    // operand so semantically identical footprints yield identical guards.
    function field(source,width,value){
        if(width!==2||(source&1)||used.intersectsBytes(source,width)||!Number.isInteger(value)||value<0||value>65535)return null;
        return {guard:`R[2]==${source}`,assignment:`R[0]=g.readProvedCartHalf(R[2],${value});`};
    }
    const rows=[field(record+2,2,11),field(record+10,2,22)],
        words=[field(packed,2,31),field(packed+2,2,37),field(packed+4,2,0)];
    assert(rows.every(Boolean)&&words.every(Boolean));
    // Missing backing is not a zero cell, and an odd / mixed-width field
    // cannot be borrowed by the other decoder for the same instruction.
    for(const x of [field(record+4,2,undefined),field(record+3,2,42),field(record,1,42),
        field(packed+6,2,42),field(START+0x900,2,42),field(PC,2,42)])assert.equal(x,null);
    const distinct=[["record",rows],["packed",words]];
    const collision=[["record",rows],["packed",[...words,field(record+10,2,42)]]];
    const same=[["record",rows],["packed",[...words,field(record+10,2,22)]]];
    const none=[["record",field(record+4,2,undefined)],["packed",field(PC,2,42)]];
    const compiler=createGuardedMemory();
    const group=[distinct,distinct.slice().reverse(),collision,collision.slice().reverse(),same,none].map((claims,i)=>{
        const statement=compiler.lower(original,claims,PC+i);
        assert.equal(statement.split(original).length,2);
        return statement;
    });
    const audit=compiler.audit();
    assert.equal(audit.conflictSites,2);
    assert.deepEqual(audit.conflictExamples,[PC+2,PC+3]);
    assert.equal(group[5],original);
    const block={key:PC|1,lines:[`  /* 0x${PC.toString(16)}: LDRH r0, [r2] */`,`  ${original}`,"  next();"]};
    const alias={...block,key:(PC+4)|1,aliasOf:PC|1,lines:block.lines.slice()};
    const arm={...block,key:PC,lines:block.lines.slice()};
    const prior={...block,key:(PC+8)|1,lines:[block.lines[0],"  preexisting();",block.lines[2]]};
    assert.equal(replaceOriginalThumbSites([block,alias,arm,prior],new Map([[PC,group[0]]]),()=>original,x=>x),1);
    assert.equal(block.lines[2],"  next();");assert.equal(alias.lines[1],`  ${original}`);assert.equal(arm.lines[1],`  ${original}`);
    assert.equal(prior.lines[1],"  preexisting();");
    return {group,addresses:[record+2,record+10,packed,packed+2,packed+4,record+4,record+3,packed+6,PC]};
}
const probes=[build(0),build(0x200)];
if(process.argv.includes("--jvm")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"guarded-memory-ownership."));
    try{
        fs.writeFileSync(path.join(d,"Probe.java"),`
class Probe {
  static int run(int k,Game g,int[] R){switch(k){
    ${probes.flatMap((p,i)=>p.group.map((c,j)=>`case ${i*6+j}: ${c} return R[0];`)).join("\n")}
    default: throw new AssertionError();}}
  public static void main(String[] args){
    int[][] addresses={${probes.map(x=>"{"+x.addresses.join(",")+"}").join(",")}};
    int[] backing={11,22,31,37,0};
    for(int i=0;i<addresses.length;i++)for(int j=0;j<6;j++)for(int k=0;k<addresses[i].length;k++)
      for(int overlay=0;overlay<2;overlay++){
        Game g=new Game();int[] r=new int[16];r[2]=g.address=addresses[i][k];g.overlay=overlay!=0;
        boolean expected=k<5&&j!=5&&!(k==1&&(j==2||j==3));
        int out=run(i*6+j,g,r),want=expected?(overlay==0?backing[k]:backing[k]|0xa500):99;
        if(out!=want||g.raw!=(expected?0:1)||g.proved!=(expected?1:0)||r[2]!=g.address)
          throw new AssertionError(i+":"+j+":"+k+":"+overlay);
      }
  }
}
class Game {
  int raw,proved,address;boolean overlay;
  int ldrh(int a){if(a!=address)throw new AssertionError();raw++;return 99;}
  int readProvedCartHalf(int a,int value){
    if(a!=address||(a&1)!=0)throw new AssertionError();
    proved++;return overlay?value|0xa500:value;
  }
}
`);
        require("node:child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("guarded ownership: record and packed cells, no ROM input, two layouts"+(process.argv.includes("--jvm")?", 216 JVM controls":""));
