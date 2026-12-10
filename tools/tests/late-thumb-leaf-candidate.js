"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync,execFileSync}=require("node:child_process");
const {prepare,verify}=require("../late-thumb-leaf-candidate.js");
const {compareAdditiveJavaRetention}=require("../check-additive-java-retention.js");
const B=0x08000000, root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-late-leaf-"));
const javac=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","javac"):"javac";
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
function fixture(i){
    const rom=Buffer.alloc(0xa00),entry=i?0x298:0xc0,start=i?0x790:0x140,
        dest=i?0x4aa:0x452,site=start+2,pool=entry+8,reg=i?7:3;
    const w=(o,v)=>rom.writeUInt32LE(v>>>0,o),h=(o,v)=>rom.writeUInt16LE(v,o);
    w(0,0xea000000|((entry-8)>>2));rom[0xb2]=0x96;
    w(entry,0xe59f0000|(reg<<12));w(entry+4,0xe12fff10|reg);w(pool,(B+start)|1);
    h(start,0x46c0);const gap=dest-site-4;
    h(site,0xf000|(gap>>12&2047));h(site+2,0xf800|(gap>>1&2047));
    h(site+4,0xe7fe);h(dest,0x4770);
    return {rom,source:B+start+1,site:B+site,target:B+dest+1,link:B+site+5,pool:B+pool,entry:B+entry};
}
const script=`
 const fs=require("node:fs"),Module=require("node:module"),path=require("node:path");
 const [file,romFile,out,report,sourceArg,siteArg,targetArg,poolArg,kind]=process.argv.slice(1);
 const sourceKey=+sourceArg,site=+siteArg,target=+targetArg,pool=+poolArg;
 const raw=fs.readFileSync(file,"utf8"),mark='  require("./java_backend")(javaDir';
 if(raw.split(mark).length!==2)throw Error("pre-emission hook drift");
 const patch=\`
   { const source=blocks.find(b=>b.key===\${sourceKey}),expected=blocks.find(b=>b.key===\${target});
     if(!source||!expected)throw Error("missing reference stock block");
     let original=blocks.slice(), prior=blocks.filter(b=>b!==expected);
     const successor=source.succs.find(e=>e.addr===\${site}+4&&e.local===true);
     const auth={blocks:prior,source,rootWitness:"independent-complete",protectedEvidence:"independent-complete",
         protectedSpans:[{start:0x08000000,end:0x080000c0},{start:\${pool},end:\${pool}+4}]};
     const call={blocks:prior,source,site:\${site},successor,authority:auth,erasedTail,allowance:1};
     const planner=require("./late-thumb-leaf-candidate.js"),plan=planner.prepare(rom,call);
     require("node:assert/strict").equal(plan.status,"prepared",JSON.stringify(plan));
     require("node:assert/strict").deepEqual(plan.block.lines,expected.lines);
     require("node:assert/strict").equal(plan.block.ninstr,expected.ninstr);
     require("node:assert/strict").deepEqual(plan.block.auditExit,expected.auditExit);
     (global.__lateTestData ||= {planner,plan,call,prior,auth,rom,expected});
     if(\${JSON.stringify(kind)}!=="stock"){
       blocks.splice(0,blocks.length,...prior,...(\${JSON.stringify(kind)}==="candidate"?[plan.block]:[]));
     }
   }
 \`;
 const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));
 process.argv=[process.execPath,file,romFile,"96","--java-dir",out,"--no-cartridge","--profile",
     path.join(path.dirname(file),"profile-empty.json"),"--audit",report];
 m._compile(raw.replace(mark,patch+mark),file);
 if(kind==="candidate"){
    const {planner,plan,call,prior,auth,rom,expected}=global.__lateTestData;
    const assert=require("node:assert/strict"), before=JSON.stringify(prior);
    const base=out.replace(/-candidate$/,"-baseline");
    const result=planner.verify(plan,base,out);
    assert.equal(result.status,"verified-exact-addition",JSON.stringify(result));assert.equal(result.key,target);
    assert(!result.admission);
    for(const [reason,test] of [
      ["authority",{allowance:2}],
      ["authority",{authority:{...auth,rootWitness:"unvalidated"}}],
      ["authority",{authority:{...auth,protectedEvidence:"unknown"}}],
      ["authority",{authority:{...auth,protectedSpans:[]}}],
      ["not-missing-exact-bl-target",{successor:{...call.successor}}],
      ["not-missing-exact-bl-target",{blocks:[...prior,expected]}],
      ["protected-span",{authority:{...auth,protectedSpans:[{start:target,end:target}]}}],
      ["protected-overlap",{authority:{...auth,protectedSpans:[{start:target-1,end:target+1}]}}]
    ]){
      if(test.blocks)test.authority={...auth,blocks:test.blocks};
      assert.equal(planner.prepare(rom,{...call,...test}).reason,reason,reason);
    }
    const withoutResume=prior.filter(b=>b.key!==site+5);
    assert.equal(planner.prepare(rom,{...call,blocks:withoutResume,authority:{...auth,blocks:withoutResume}}).reason,"not-retained-continuation");
    const wrongMode=[...prior,{key:(target-1)&~3,lines:[],succs:[]}];
    assert.equal(planner.prepare(rom,{...call,blocks:wrongMode,authority:{...auth,blocks:wrongMode}}).reason,"decoded-overlap");
    for(const side of ["origin","destination"]){
      const armKey=(target-1)&~3,other=target+0x20,
        aliases=[...prior,{key:side==="origin"?armKey:other,aliasOf:side==="origin"?other:armKey,lines:[],succs:[]}];
      assert.equal(planner.prepare(rom,{...call,blocks:aliases,authority:{...auth,blocks:aliases}}).reason,"decoded-overlap");
    }
    const overlap=[...prior,{key:target+0x10,lines:["  /* 0x"+(target-1).toString(16)+": alias bytes */"],succs:[]}];
    assert.equal(planner.prepare(rom,{...call,blocks:overlap,authority:{...auth,blocks:overlap}}).reason,"decoded-overlap");
    const neighbor=[...prior,{key:target+0x10,lines:[],succs:[{addr:target-1,thumb:true}]}];
    assert.equal(planner.prepare(rom,{...call,blocks:neighbor,authority:{...auth,blocks:neighbor}}).reason,"competing-ingress");
    const changed=Buffer.from(rom);changed.writeUInt16LE(0x4718,target-1-0x08000000);
    assert.equal(planner.prepare(changed,call).reason,"not-singleton-bx-lr");
    assert.equal(planner.verify({...plan},base,out).reason,"candidate-identity");
    assert.equal(planner.verify(plan,out,out).reason,"nonadditive-or-unexpected-output");
    const shards=fs.readdirSync(out).filter(n=>/^JavaBlock\\d+\\.java$/.test(n));
    let corrupted=false;
    for(const n of shards){
      const p=path.join(out,n),s=fs.readFileSync(p,"utf8");
      if(!s.includes("int _bx14="))continue;
      corrupted=true;fs.writeFileSync(p,s.replace("int _bx14=","int _bx14 ="));
      assert.equal(planner.verify(plan,base,out).reason,"nonadditive-or-unexpected-output");
      fs.writeFileSync(p,s);
    }
    assert(corrupted,"negative fixture must mutate the added method");
    assert.equal(JSON.stringify(prior),before);
 }
`;
function run(f,i,kind){
    const rom=path.join(tmp,`cart${i}.gba`),out=path.join(tmp,`case${i}-${kind}`),report=out+".json";
    fs.writeFileSync(rom,f.rom);
    const p=spawnSync(process.execPath,["-e",script,path.join(root,"tools/recompiler.js"),rom,out,report,
        String(f.source),String(f.site),String(f.target),String(f.pool),kind],{encoding:"utf8"});
    assert.equal(p.status,0,p.stderr);return out;
}
function jvm(f,out,i){
    const runtime=path.join(root,"java/src/com/gba2apk/game"),source=path.join(tmp,"Probe"+i+".java");
    fs.writeFileSync(source,`
package com.gba2apk.game;
class Probe${i} {
  public static void main(String[] args) {
    Game g=new Game(new byte[0]); g.CPSR=0xa000003f; g.R[14]=${f.link};
    g.R[0]=0x76543210; g.R[15]=${f.target-1};
    int cost=Program.run(g,${f.target});
    if(cost!=1 || g.R[15]!=${f.link-1} || g.R[14]!=${f.link} ||
        g.CPSR!=0xa000003f || g.R[0]!=0x76543210)throw new AssertionError("detached singleton return");
  }
}
`);
    const javaFiles=p=>fs.readdirSync(p).filter(n=>n.endsWith(".java")).map(n=>path.join(p,n));
    const classes=path.join(tmp,"classes"+i);
    execFileSync(javac,["-J-Xmx320m","-J-XX:ActiveProcessorCount=1","--release","8","-d",classes,
        ...javaFiles(out),...javaFiles(runtime),source],{stdio:"pipe"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"+i],{stdio:"pipe"});
}
try{
    for(let i=0;i<2;i++){
        const f=fixture(i),baseline=run(f,i,"baseline"),stock=run(f,i,"stock"),candidate=run(f,i,"candidate");
        const delta=compareAdditiveJavaRetention(baseline,candidate);
        assert.equal(delta.additive,true);
        assert.deepEqual(delta.added,["0x"+f.target.toString(16).padStart(8,"0")]);
        const names=fs.readdirSync(stock).sort();
        assert.deepEqual(fs.readdirSync(candidate).sort(),names);
        for(const n of names)assert.deepEqual(fs.readFileSync(path.join(candidate,n)),fs.readFileSync(path.join(stock,n)));
        if(process.argv.includes("--jvm"))jvm(f,candidate,i);
    }
    console.log("PASS singleton Thumb BL leaf: two stock-equivalent staged candidates, exact retention and refusals");
}finally{fs.rmSync(tmp,{force:true,recursive:true});}
