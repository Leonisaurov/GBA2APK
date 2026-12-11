"use strict";

// JVM integration fixture, not an APK path. Synthetic guest ARM builds two
// WRAM donors in its own code and uses real DMA3 MMIO. The Java candidate
// is built from independent source roles and exact synthetic Thumb bytes
// at compile time; no cartridge or ARM/Thumb interpreter at runtime.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_WRAM_RUNTIME_TEST_ROOT||path.resolve(__dirname,"../..");
const {fixture,layouts}=require(path.join(root,"tools/tests/fragmented-wram-live.js"));
const {inspect}=require(path.join(root,"tools/arm-rooted-fragment-install.js"));
const {inspect:proveDonors}=require(path.join(root,"tools/arm-rooted-wram-donor.js"));
const {emit:renderRegistration}=require(path.join(root,"tools/wram-fragmented-java-manifest.js"));
const {createHash}=require("node:crypto");
const production=process.argv.includes("--production-cli");
const bankProof=process.argv.includes("--typed-bank-regression");
const rooted=production||process.argv.includes("--rooted-single-input");
const flags=production?["--prove-rooted-fragmented-wram"]:[];
const B=0x08000000, bytes=12, sha=x=>createHash("sha256").update(x).digest("hex");
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function run(exe,args){
    const r=spawnSync(exe,args,{cwd:root,encoding:"utf8",timeout:120000,maxBuffer:8*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
}
function candidateScript(tmp){
    const tools=path.join(tmp,"tools");fs.mkdirSync(tools);
    const orig=path.join(root,"tools","recompiler.js"),driver=path.join(tools,"recompiler.js");
    for(const n of fs.readdirSync(path.dirname(orig)))if(n!=="recompiler.js")
        fs.symlinkSync(path.join(path.dirname(orig),n),path.join(tools,n));
    const src=fs.readFileSync(orig,"utf8"),
        needle='  require("./java_backend")(javaDir, rom, entryTarget, blocks, noCartridge, cartFetchTiming,';
    assert.equal(src.split(needle).length,2);
    const rootedPatch=`
  const stage = require("./wram-rooted-java-plan").stage(rom,blocks);
  if(stage.status === "candidate-rooted-fragmented-java-plan"){
    if(stage.blocks.length !== blocks.length+5)throw Error("fixture-rooted: unexpected additional blocks");
    fs.mkdirSync(javaDir,{recursive:true});
    fs.writeFileSync(require("node:path").join(javaDir,stage.registration.file),stage.registration.source,{flag:"wx"});
    fs.writeFileSync(process.env.GBA_WRAM_TEST_ID,stage.imageId,{flag:"wx"});
    blocks.splice(0,blocks.length,...stage.blocks);
  }else{
    console.error("[rooted-wram] unchanged: "+stage.reason);
  }
`;
    fs.writeFileSync(driver,src.replace(needle,(rooted?rootedPatch:`
  const plan = JSON.parse(fs.readFileSync(process.env.GBA_WRAM_TEST_PLAN,"utf8"));
  const stage = require("./wram-fragmented-java-blocks").stage(rom,plan.image,plan.heads,blocks);
  if(stage.status !== "candidate-fragmented-java-blocks")throw Error("fixture-stage: "+stage.reason);
  if(stage.blocks.length !== blocks.length+5)throw Error("fixture-stage: unexpected additional blocks");
  fs.writeFileSync(process.env.GBA_WRAM_TEST_ID,stage.imageId,{flag:"wx"});
  blocks.splice(0,blocks.length,...stage.blocks);
`)+needle));
    return driver;
}
function fixturePlan(s,index,cut){
    const f=fixture(s,"complete",true,cut),
        at=f.labels.join+4,op=f.rom.readUInt32LE(at),literal=at+8+(op&0xfff),
        v=s.ram+(index?3*s.mirror:0), keyed=v|1, target=(v+8)|1, link=(v+4)|1;
    assert.equal(f.rom.readUInt32LE(literal),s.ram|1);
    f.rom.writeUInt32LE(keyed,literal);
    const contents=Buffer.concat([f.rom.subarray(s.prefix,s.prefix+cut),f.rom.subarray(s.suffix,s.suffix+bytes-cut)]);
    if(rooted){
        // Remove the duplicate raw sample. Only the real original STRH
        // constants and their emitted store semantics are evidence.
        f.rom.fill(0xff,s.prefix,s.prefix+cut);
        f.rom.fill(0xff,s.suffix,s.suffix+bytes-cut);
        return {f,image:{virtualStart:v,returnAddress:B+f.labels.returned},contents};
    }
    const evidence=fixture(s,"complete");
    const owners=[{id:"prefix",source:B+s.prefix,bytes:2},{id:"suffix",source:B+s.suffix,bytes:10}]
        .map(x=>({...x,provenance:"attested-immutable-rom-owner"}));
    // Separately prove the original ROM-donor image geometry. The live
    // variant is deliberately not that receipt: it builds its donors in
    // WRAM; its Game registrations and live transfers are checked below.
    const p=inspect(evidence.rom,{romSha256:sha(evidence.rom),owners,
        destination:s.ram,bytes,thumbBl:[{address:s.ram,target:(s.ram+8)|1}]});
    assert.equal(p.status,"composed-image-at-attested-launch");
    const image={...p,launchKey:keyed,virtualStart:v,virtualEnd:v+bytes,launchSite:B+f.labels.join+8,
        returnAddress:B+f.labels.returned,pairs:[{address:v,target,link,sourceHalves:[B+s.prefix,B+s.suffix]}]};
    const heads=[0,4,6,8,10].map(offset=>{
        const width=offset===0?4:2,origins=Array.from({length:width},(_,i)=>{
            const off=offset+i,low=off<2;
            return {owner:low?"prefix":"suffix",source:B+(low?s.prefix+off:s.suffix+off-2),
                writer:s.ram+(low?0:2),writerBytes:low?2:10};
        });
        return {address:v+offset,isa:"Thumb",width,origins,...(!offset?{target,link}:{})};
    });
    return {f,image,heads,contents};
}
function launch(config,tmp,driver){
    const {s,index,cut}=config,{f,image,heads,contents}=fixturePlan(s,index,cut);
    const dir=fs.mkdtempSync(path.join(tmp,"case-")),gen=path.join(dir,"gen"),cls=path.join(dir,"classes"),
        cart=path.join(dir,"fixture.gba"),plan=path.join(dir,"plan.json"),idPath=path.join(dir,"id"),
        probe=path.join(dir,"FragmentRuntimeProbe.java");
    fs.mkdirSync(cls);fs.writeFileSync(cart,f.rom);
    if(!rooted)fs.writeFileSync(plan,JSON.stringify({image,heads}));
    const cli=spawnSync(process.execPath,[driver,cart,"160","--profile",path.join(root,"tools/profile-empty.json"),
        "--java-dir",gen,"--no-cartridge",...flags],{cwd:root,encoding:"utf8",maxBuffer:8*1024*1024,
        env:{...process.env,GBA_WRAM_TEST_PLAN:plan,GBA_WRAM_TEST_ID:idPath}});
    assert.equal(cli.status,0,cli.stdout+cli.stderr);
    if(production)assert.match(cli.stderr,/\[rooted-wram\] additive/);
    if(rooted){
        const stock=path.join(dir,"stock");
        run(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"160","--profile",
            path.join(root,"tools/profile-empty.json"),"--java-dir",stock,"--no-cartridge"]);
        const registration=fs.readFileSync(path.join(gen,"FragmentedThumbCodeRegistration.java"));
        run(process.execPath,[path.join(root,"tools/check-additive-java-retention.js"),stock,gen,
            "--fragmented-thumb-registration-sha256",sha(registration),...(production?["--fragmented-thumb-entry-hook"]:[])]);
        const cappedStock=path.join(dir,"stock-capped"),cappedCandidate=path.join(dir,"candidate-capped");
        const command=(driver,out)=>[driver,cart,"3","--profile",path.join(root,"tools/profile-empty.json"),
            "--java-dir",out,"--no-cartridge"];
        run(process.execPath,command(path.join(root,"tools/recompiler.js"),cappedStock));
        const dry=spawnSync(process.execPath,[...command(driver,cappedCandidate),...flags],{cwd:root,encoding:"utf8",
            env:{...process.env,GBA_WRAM_TEST_ID:path.join(dir,"capped-id")}});
        assert.equal(dry.status,0,dry.stdout+dry.stderr);
        assert.match(dry.stderr,production?/\[rooted-wram\] (outer-not-emitted|required-arm-instruction-not-emitted)/:/\[rooted-wram\] unchanged: (outer-not-emitted|required-arm-instruction-not-emitted)/);
        const snapshot=dir=>fs.readdirSync(dir).sort().map(n=>[n,sha(fs.readFileSync(path.join(dir,n)))]);
        assert.deepEqual(snapshot(cappedCandidate),snapshot(cappedStock),"rejected plan must leave precise stock output");
        assert(!fs.existsSync(path.join(dir,"capped-id")));
    }
    fs.unlinkSync(cart);
    if(!rooted)fs.unlinkSync(plan);
    const id=production?/new FragmentedThumbCode\("([a-f0-9]+)"/.exec(fs.readFileSync(path.join(gen,"FragmentedThumbCodeRegistration.java"),"utf8"))[1]:fs.readFileSync(idPath,"utf8");assert.match(id,/^[0-9a-f]{64}$/);
    if(!rooted){
        const donorProof=proveDonors(f.rom);
        assert.equal(donorProof.status,"proved-reset-wram-donors");
        // Scope remains a harness with explicit complete site inventory; the
        // registration must derive values and validate bytes from the input.
        const sites=[f.labels.prefixSeen-8,f.labels.prefixSeen+24,f.labels.suffixSeen-8,
            f.labels.suffixSeen+24].map(site=>B+site);
        const registration=renderRegistration(f.rom,{image,heads,donorProof,sites});
        assert.equal(registration.status,"candidate-java-registration",JSON.stringify(registration));
        assert.equal(registration.imageId,id);
        fs.writeFileSync(path.join(gen,registration.file),registration.source);
    }
    const v=image.virtualStart,outer=image.returnAddress;
    const logical=[0,8,10,4,6].map(off=>(v+off)|1);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class FragmentRuntimeProbe {
    static void eq(int got,int expected,String what){
        if(got!=expected)throw new AssertionError(what+": "+Integer.toHexString(got)+" / "+Integer.toHexString(expected));
    }
    static final class Returned extends RuntimeException {}
    static void run(boolean reverse, int corruptLane, int aliasTop, int storeWidth, int bankAction){
        Game g=new Game(new byte[0]);g.keys(reverse?1:0);
        int base=${s.ram},virtual=${v},mirror=${s.mirror};
        int[] expected={${[...contents].join(",")}},keys={${logical.join(",")}},seen={0,0,0};
        // Only harness registration and canaries are host-written. Guest
        // code creates donor bytes and initiates every image transfer.
        ${production?"":"g.installExperimentalFragmentedThumbCode(FragmentedThumbCodeRegistration.create());"}
        for(int i=-1;i<=expected.length;i++)g.wb(base+i,0xa5);
        g.blockObserver=key->{
            if(key==${B+f.labels.prefixSeen}||key==${B+f.labels.suffixSeen}){
                eq(key,reverse?${B+f.labels.suffixSeen}:${B+f.labels.prefixSeen},"encountered first original transfer");
                eq(seen[0]++,0,"transfer boundary count");
                for(int i=0;i<expected.length;i++){
                    boolean written=reverse?i>=${cut}:i<${cut};
                    eq(g.rb(base+mirror+i),written?expected[i]:0xa5,"first fragment only "+i);
                }
            }
            if(key>=virtual&&key<virtual+expected.length){
                int n=seen[1]++;
                if(n>=keys.length)throw new AssertionError("unexpected repeated virtual dispatch");
                eq(key,keys[n],"exact architectural virtual key "+n);
                eq(g.CPSR&32,32,"Thumb mode");
                if(n==0){
                    for(int i=0;i<expected.length;i++)eq(g.rb(base+i),expected[i],"full physical lane "+i);
                    eq(g.rh(0x040000de)&0x8000,0,"DMA disabled on entry");
                    if(bankAction==1){
                        g.installTypedRamBank(base,4,new int[]{0,4},new int[0],new int[0]);
                    }else if(bankAction==2){
                        g.installTypedRamBank(base+expected.length+4,4,new int[]{0,4},new int[0],new int[0]);
                    }else if(bankAction==3){
                        boolean refused=false;
                        try { g.installTypedRamBank(base,4,new int[]{0,5},new int[0],new int[0]); }
                        catch(IllegalStateException expectedRefusal) {
                            if(!expectedRefusal.getMessage().contains("tramos de código"))throw expectedRefusal;
                            refused=true;
                        }
                        if(!refused)throw new AssertionError("invalid typed bank admitted");
                    } else if(corruptLane>=0){
                        int where=base+mirror*4+corruptLane+aliasTop, data=0;
                        for(int i=0;i<storeWidth;i++){
                            eq(g.rb(where+i),expected[corruptLane+i],"read alias matches physical byte");
                            data|=expected[corruptLane+i]<<(i*8);
                        }
                        // Do not change ROM/guest code bytes: an ordinary
                        // store to the same physical lane still revokes provenance.
                        if(storeWidth==1)g.wb(where,data);
                        else if(storeWidth==2)g.wh(where,data);
                        else g.ww(where,data);
                    }else if(aliasTop!=0){
                        // Adjacent high alias writes must not clear a live image.
                        g.wb(base+aliasTop-1,0xa5);g.wb(base+aliasTop+expected.length,0xa5);
                    }
                }
                else {
                    eq(g.R[14],${(v+4)|1},"BL virtual tagged return");
                    if(n>=2)eq(g.R[4],0x49,"callee marker");
                    if(n>=4)eq(g.R[5],0x5d,"return movement marker");
                }
            }
            if(key==${outer}){
                eq(seen[2]++,0,"ARM continuation visit count");
                eq(g.CPSR&32,0,"returned ARM state");
                eq(g.R[6],${outer},"original outer register");
                throw new Returned();
            }
        };
        try{
            g.stepLogicFrame(4096);
            throw new AssertionError("fixture did not reach its original ARM continuation");
        }catch(Returned end){
            if(bankAction==1)throw new AssertionError("overlapping typed bank left old fragmented Thumb executable");
            if(corruptLane>=0)throw new AssertionError("equal-byte mirror write resurrected a receipt");
        }catch(IllegalStateException refusal){
            if((corruptLane<0&&bankAction!=1)||seen[1]!=1||seen[2]!=0||!refusal.getMessage().contains("fragmentad"))throw refusal;
            eq(g.R[4],0,"callee not dispatched");
            eq(g.R[5],0,"continuation not dispatched");
            return;
        }
        eq(seen[0],1,"first transfer boundary");
        eq(seen[1],keys.length,"all virtual keys visited");
        eq(seen[2],1,"ARM continuation reached");
        eq(g.rb(base-1),0xa5,"left canary");
        eq(g.rb(base+expected.length),0xa5,"right canary");
        // Observe the actual bus latch through a later independent DMA3.
        // This host postcondition changes no byte in the installed image.
        int out=base+0x80,last=reverse?${contents.readUInt16LE(cut-2)}:0x4770;
        g.ww(0x040000d4,0x3ff0);g.ww(0x040000d8,out);g.ww(0x040000dc,0x84000001);
        eq(g.rw(out),last|(last<<16),"latched final guest halfword");
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("no-cart build flag");
        for(boolean reverse:new boolean[]{false,true}){
            if(${bankProof}){
                run(reverse,-1,0,1,1);
                run(reverse,-1,0,1,2);
                run(reverse,-1,0,1,3);
                continue;
            }
            run(reverse,-1,0,1,0);
            for(int top:new int[]{0,0x10000000,0xf0000000}){
                if(top!=0)run(reverse,-1,top,1,0);
                run(reverse,1,top,1,0);run(reverse,3,top,1,0);
                run(reverse,0,top,2,0);run(reverse,2,top,2,0);
                run(reverse,0,top,4,0);
            }
        }
    }
}
`);
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",cls,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(java,["-Xmx128m","-cp",cls,"com.gba2apk.game.FragmentRuntimeProbe"]);
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"wram-fragment-runtime-"));
try{
    const driver=production?path.join(root,"tools/recompiler.js"):candidateScript(tmp);
    const cuts=rooted?[2,4,6]:[2],n=layouts.length*cuts.length*2;
    layouts.forEach((s,index)=>cuts.forEach(cut=>launch({s,index,cut},tmp,driver)));
    if(bankProof)console.log("Typed WRAM bank ownership: "+n+" stale-image refusals and "+(n*2)+" unchanged adjacent/invalid controls without ROM");
    else console.log("Fragmented WRAM Java: "+(n*3)+" completed dual-DMA Thumb BL→ARM routes and "+(n*15)+
        " equal-byte alias refusals over bytes, halfwords and words; no ROM at run time"+(rooted?" (single original input)":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
