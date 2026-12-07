"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync,execFileSync}=require("node:child_process");
const {readDetachedDispatch}=require("../check-detached-dispatch-delta.js");
const {compareAdditiveJavaRetention}=require("../check-additive-java-retention.js");
const BASE=0x08000000,root=path.resolve(__dirname,"../.."),
    tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-natural-cap-leaf-")),file=path.join(root,"tools/recompiler.js");
const hex=x=>x.toString(16).padStart(8,"0");
const signed=(x,bits)=>x<<(32-bits)>>(32-bits);

function fixture(i){
    const rom=Buffer.alloc(0xa00,0xff);
    const entry=i?0x2a8:0xc0, start=i?0x792:0x140, dest=i?0x4aa:0x452, site=start+(i?0x36:0x20),
        resume=site+4,pool=i?entry-0x18:entry+8,reg=i?7:3;
    const w=(off,n)=>rom.writeUInt32LE(n>>>0,off),h=(off,n)=>rom.writeUInt16LE(n,off);
    w(0,0xea000000|((entry-8)>>2));rom[0xb2]=0x96;
    const delta=pool-entry-8;
    w(entry,(delta<0?0xe51f0000:0xe59f0000)|(reg<<12)|Math.abs(delta));
    w(entry+4,0xe12fff10|reg);w(pool,(BASE+start)|1);
    h(start,(i?0xd000:0xd100)|((resume-start-4)>>1&255)); // Independent taken path to resume.
    h(start+2,0xe000|((site-start-6)>>1&2047));
    const gap=dest-site-4;
    h(site,0xf000|(gap>>12&2047));h(site+2,0xf800|(gap>>1&2047));
    h(resume,0xe7fe);h(dest,0x4770);

    // External synthetic layout, checked from original bytes without the
    // recompiler, guessed targets, or the candidate's result. Everything
    // except the singleton callee is protected, including all gaps/data.
    const u=off=>rom.readUInt16LE(off),W=off=>rom.readUInt32LE(off);
    assert.equal(W(0)>>>24,0xea);
    assert.equal(8+4*signed(W(0)&0xffffff,24),entry);
    assert.equal((W(entry)&0xff7f0000)>>>0,0xe51f0000);
    assert.equal((W(entry+4)&0xfffffff0)>>>0,0xe12fff10);
    assert.equal(entry+8+((W(entry)&0x00800000)?1:-1)*(W(entry)&4095),pool);
    assert.equal((W(entry)>>>12)&15,W(entry+4)&15);
    assert.equal(W(pool),(BASE+start)|1);
    assert.equal(u(start)&0xff00,i?0xd000:0xd100);
    assert.equal(u(start+2)&0xf800,0xe000);
    assert.equal(u(site)&0xf800,0xf000);assert.equal(u(site+2)&0xf800,0xf800);
    assert.equal(start+4+2*signed(u(start)&255,8),resume);
    assert.equal(start+6+2*signed(u(start+2)&2047,11),site);
    assert.equal(site+4+4096*signed(u(site)&2047,11)+2*(u(site+2)&2047),dest);
    assert.equal(u(resume),0xe7fe);assert.equal(u(dest),0x4770);
    const protectedSpans=[{start:BASE,end:BASE+dest},{start:BASE+dest+2,end:BASE+rom.length}];
    return {rom,entry:BASE+entry,origin:BASE+start+1,source:BASE+site+1,site:BASE+site,target:BASE+dest+1,
        link:BASE+resume+1,protectedSpans};
}

function stage(){
    const fs=require("node:fs"),Module=require("node:module"),path=require("node:path"),
        assert=require("node:assert/strict");
    const [file,romFile,out,report,cap,baseline,descriptor]=process.argv.slice(1);
    const map=JSON.parse(descriptor),raw=fs.readFileSync(file,"utf8"),mark='  require("./java_backend")(javaDir';
    assert.equal(raw.split(mark).length,2,"pre-emission hook drift");
    const patch=`
       { const map=${JSON.stringify(map)};
         const assert=require("node:assert/strict");
         const source=blocks.find(b=>b.key===map.source),before=blocks.slice();
         assert(source);
         assert(!blocks.some(b=>b.key===map.target),"stock target must be absent at the ordinary cap");
         const pending=pendingDirectAtLimit.get(map.source+":"+map.site+":"+map.target);
         assert(pending&&pending.limit===maxBlocks,"exact original capped worklist evidence");
         const successor=source.succs.find(e=>e.addr===map.site+4&&e.local===true);
         const authority={blocks,source,rootWitness:"independent-complete",protectedEvidence:"independent-complete",
            protectedSpans:map.protectedSpans};
         const planner=require("./late-thumb-leaf-candidate.js");
         const input={blocks,source,successor,site:map.site,authority,erasedTail,allowance:1};
         const veto={start:map.target-1,end:map.target+1};
         assert.equal(planner.prepare(rom,{...input,authority:{...authority,
            protectedSpans:[...authority.protectedSpans,veto]}}).reason,"protected-overlap");
         const plan=planner.prepare(rom,input);
         assert.equal(plan.status,"prepared",JSON.stringify(plan));
         blocks.push(plan.block);
         for(let i=0;i<before.length;i++)assert.equal(blocks[i],before[i]);
         global.__naturalCapLeaf={plan,planner};
       }
    `;
    const m=new Module(file,module);
    m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));
    process.argv=[process.execPath,file,romFile,cap,"--java-dir",out,"--no-cartridge","--profile",
        path.join(path.dirname(file),"profile-empty.json"),"--audit",report];
    m._compile(raw.replace(mark,patch+mark),file);
    const {plan,planner}=global.__naturalCapLeaf;
    const verdict=planner.verify(plan,baseline,out);
    assert.equal(verdict.status,"verified-exact-addition",JSON.stringify(verdict));
    assert.equal(verdict.key,map.target);assert.equal(verdict.admission,false);
}
function run(args){
    const result=spawnSync(process.execPath,args,{encoding:"utf8"});
    assert.equal(result.status,0,result.stderr||result.stdout);
}
function jvm(f,out,i){
    const runtime=path.join(root,"java/src/com/gba2apk/game"),source=path.join(tmp,"Probe"+i+".java"),
        classes=path.join(tmp,"classes"+i),tool=name=>process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin",name):name;
    const javaFiles=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
    fs.writeFileSync(source,`
package com.gba2apk.game;
class Probe${i} {
  static void step(Game g,int key,int after,int cpsr) {
    if(Program.run(g,key)<=0 || g.R[15]!=after || g.CPSR!=cpsr)
      throw new AssertionError("dispatch/PC/CPSR at "+Integer.toHexString(key));
  }
  public static void main(String[] args) {
    if(!Program.NO_CARTRIDGE) throw new AssertionError("cartridge retained");
    for(int take=0;take<2;take++) {
      Game g=new Game(new byte[0]); int flags=0xa0000000;
      if(take==${i}) flags|=0x40000000;
      g.CPSR=flags|0x1f; g.R[14]=0x07654321; g.R[0]=0x76543210;
      step(g,${f.entry},${f.origin-1},flags|0x3f);
      step(g,${f.origin},take==1?${f.link-1}:${f.source-1},flags|0x3f);
      if(take==0) {
        step(g,${f.source},${f.target-1},flags|0x3f);
        if(g.R[14]!=${f.link}) throw new AssertionError("BL LR");
        step(g,${f.target},${f.link-1},flags|0x3f);
      }
      step(g,${f.link},${f.link-1},flags|0x3f);
      if(g.R[14]!=(take==0?${f.link}:0x07654321) || g.R[0]!=0x76543210)
        throw new AssertionError("return control/register state");
    }
  }
}
`);
    execFileSync(tool("javac"),["-J-Xmx320m","-J-XX:ActiveProcessorCount=1","--release","8","-d",classes,
        ...javaFiles(out),...javaFiles(runtime),source],{stdio:"pipe"});
    execFileSync(tool("java"),["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"+i],{stdio:"pipe"});
}
try{
    for(let i=0;i<2;i++){
        const f=fixture(i),rom=path.join(tmp,`cart${i}.gba`),low=path.join(tmp,`low${i}`),
            high=path.join(tmp,`high${i}`),staged=path.join(tmp,`staged${i}`);
        fs.writeFileSync(rom,f.rom);
        const stock=(n,out)=>run([file,rom,String(n),"--java-dir",out,"--no-cartridge","--profile",
            path.join(root,"tools/profile-empty.json"),"--audit",out+".json"]);
        const cap=4;
        stock(cap,low);stock(64,high);
        const old=readDetachedDispatch(low,false,true),reference=readDetachedDispatch(high,false,true);
        assert.deepEqual([...old.keys].sort((a,b)=>a-b),[f.entry,f.origin,f.source,f.link].sort((a,b)=>a-b));
        assert(!old.keys.has(f.target));assert(reference.keys.has(f.target));
        const report=JSON.parse(fs.readFileSync(low+".json","utf8"));
        const pending=report.coverage.directBudgetFrontier.examples.find(e=>
            e.from===f.source&&e.site===f.site&&e.target===f.target);
        assert(pending&&pending.limit===cap,JSON.stringify(report.coverage.directBudgetFrontier));
        run(["-e","("+stage.toString()+")()",file,rom,staged,staged+".json",String(cap),low,
            JSON.stringify({source:f.source,site:f.site,target:f.target,protectedSpans:f.protectedSpans})]);
        const delta=compareAdditiveJavaRetention(low,staged),added=readDetachedDispatch(staged,false,true);
        assert.equal(delta.additive,true);assert.deepEqual(delta.added,["0x"+hex(f.target)]);
        assert.deepEqual(added.exact.get(f.target),reference.exact.get(f.target));
        const names=fs.readdirSync(high).sort();
        assert.deepEqual(fs.readdirSync(staged).sort(),names);
        for(const name of names)assert.deepEqual(fs.readFileSync(path.join(staged,name)),fs.readFileSync(path.join(high,name)),name);
        if(process.argv.includes("--jvm"))jvm(f,staged,i);
    }
    console.log("PASS naturally capped Thumb BL: two layouts, exact pending edge, retained low-cap blocks, Java identical to stock high-cap"+
        (process.argv.includes("--jvm")?", detached JVM takes both branches":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
