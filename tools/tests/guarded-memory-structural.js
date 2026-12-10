"use strict";
const assert=require("node:assert/strict"),os=require("node:os"),path=require("node:path"),fs=require("node:fs");
const {createGuardedMemory}=require("../guarded-memory"),{translateThumb}=require("../arm");
const ROM=0x08000000,PC=ROM+0x100;
const make=(address,width,backing)=>({cell:{address,width,backing}});
const baseline=createGuardedMemory();
const legacy="R[0] = g.ldrh(R[2]);",guard={guard:"R[2]>0",assignment:"R[0]=4;"};
assert.equal(baseline.lower(legacy,[["legacy",guard]],PC),`if ((R[2]>0)) { R[0]=4; } else { ${legacy} }`);
assert(!("structuralSites" in baseline.audit()));
const definitions=[
    {width:1,dst:2,base:2,index:3,offset:0,raw:"rb",op:0x5cd2},
    {width:2,dst:0,base:2,offset:6,raw:"ldrh",op:0x88d0},
    {width:4,dst:3,base:4,index:3,offset:0,raw:"rw",op:0x58e3},
];
const emitted=[];
for(const delta of [0,0x400])for(const def of definitions){
    const site={...def,romLength:0x1000},scope=createGuardedMemory();
    const addr=`R[${def.base}]`+(def.index===undefined?"":`+R[${def.index}]`)+(def.offset?`+${def.offset}`:"");
    const original=`R[${site.dst}] = g.${site.raw}(${addr});`;
    const a=ROM+0x300+delta,b=a+8,c=b+8,largest=2**(8*def.width)-1;
    const record=[make(a,def.width,7),make(b,def.width,11)],packed=[make(c,def.width,largest),make(a,def.width,7)];
    const disjoint=[["record",record],["packed",packed]],competing=[["record",record],["packed",[...packed,make(b,def.width,19)]]];
    const good=scope.lower(original,disjoint,PC,site),bad=scope.lower(original,competing,PC+2,site);
    for(const reverse of [disjoint.slice().reverse(),[...disjoint].reverse().map(([n,r])=>[n,r.slice().reverse()])])
        assert.equal(scope.lower(original,reverse,PC,site),good);
    assert.equal(scope.lower(original,competing.slice().reverse(),PC+2,site),bad);
    assert.equal(good.match(/case 0x/g).length,3);assert.equal(bad.match(/case 0x/g).length,2);
    assert.equal(scope.audit().conflictSites,1);
    assert.deepEqual(scope.audit().byOwner,{packed:2,record:2});
    assert.equal(scope.lower(original,[["record",make(a,def.width,8)],["packed",make(a,def.width,4)]],PC+4,site),original);
    assert.equal(scope.lower(original,[["record",[]],["packed",null]],undefined,site),original);
    assert.equal(scope.lower(original,[...disjoint,["opaque",guard]],PC+6,site),original);
    assert.equal(scope.audit().rejectedStructuralSites,1);
    assert.equal(scope.lower(original,[["",record]],undefined,site),original);
    for(const invalid of [
        make(a,def.width===1?2:1,4),make(a,def.width,undefined),make(a,def.width,largest+1),
        make(a,def.width,-1),make(a,def.width,3.25),make(a+0x02000000,def.width,4),
        make(ROM+site.romLength,def.width,4),make(ROM+0xbf,def.width,4),make(NaN,def.width,4),
        {cell:record[0].cell,guard:"true"}, {cell:record[0].cell,assignment:"unexpected();"},
    ])assert.equal(scope.lower(original,[["record",record],["packed",invalid]],undefined,site),original);
    if(def.width!==1)assert.equal(scope.lower(original,[["record",make(a+1,def.width,4)]],undefined,site),original);
    assert.equal(scope.lower(original,[["record",Array.from({length:257},()=>record[0])]],undefined,site),original);
    assert.equal(scope.lower(original,disjoint,undefined,{...site,dst:15}),original);
    for(const wrong of [original+"finish();",original.replace(site.raw,"ldrsh"),original.replace(addr,"R[15]")])
        assert.equal(scope.lower(wrong,disjoint,undefined,site),wrong);
    // Check the real Thumb lowerer IR, including byte cast and extra
    // parentheses. No natural-language/Java predicate is interpreted.
    const ir=translateThumb(def.op,PC);
    assert.notEqual(scope.lower(ir,disjoint,undefined,site),ir);
    emitted.push({good,bad,a,b,c,...def});
}
if(process.argv.includes("--jvm")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"guarded-structural-jvm."));
    try{
        fs.writeFileSync(path.join(d,"Probe.java"),`
class Probe {
  static int go(int key,Game g,int[] R){switch(key){
    ${emitted.flatMap((p,i)=>[p.good,p.bad].map((body,j)=>`case ${2*i+j}: ${body} return R[${p.dst}];`)).join("\n")}
    default:throw new AssertionError();}}
  public static void main(String[] args){
    int[][] defs={${emitted.map(p=>"{"+[p.width,p.dst,p.base,p.index??-1,p.offset,p.a,p.b,p.c].join(",")+"}").join(",")}};
    for(int k=0;k<defs.length;k++)for(int conflict=0;conflict<2;conflict++)for(int pick=0;pick<6;pick++)for(int overlay=0;overlay<2;overlay++){
      int[] v=defs[k],r=new int[16];Game g=new Game();g.width=v[0];
      g.address=pick<3?v[pick+5]:pick==3?v[5]+1:pick==4?v[7]+v[0]:0x02000000;
      r[v[2]]=g.address-v[4]-(v[3]==-1?0:4);if(v[3]!=-1)r[v[3]]=4;
      int[] expectedReg=r.clone();
      boolean typed=pick<3&&!(conflict==1&&pick==1);
      g.backing=pick==0?7:pick==1?11:v[0]==4?-1:(1<<(8*v[0]))-1;
      g.overlay=overlay;
      int want=typed?g.transform(g.backing):99;expectedReg[v[1]]=want;
      if(go(2*k+conflict,g,r)!=want||g.raw!=(typed?0:1)||g.proved!=(typed?1:0)||!java.util.Arrays.equals(r,expectedReg))
        throw new AssertionError(k+":"+conflict+":"+pick+":"+overlay);
    }
  }
}
class Game {
  int address,width,raw,proved,overlay,backing;
  int rw(int a){return raw(a,4);} int ldrh(int a){return raw(a,2);} int rb(int a){return raw(a,1);}
  int readProvedCartWord(int a,int v){return read(a,v,4);} int readProvedCartHalf(int a,int v){return read(a,v,2);}
  int readProvedCartByte(int a,int v){return read(a,v,1);}
  int raw(int a,int w){if(a!=address||w!=width)throw new AssertionError();raw++;return 99;}
  int read(int a,int v,int w){if(a!=address||v!=backing||w!=width)throw new AssertionError();proved++;return transform(v);}
  int transform(int v){return overlay==0?v:(v&~255)|0x66;}
}
`);
        require("node:child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("structural guarded cells: exact Thumb reads across three widths"+(process.argv.includes("--jvm")?", 144 JVM cases":""));
