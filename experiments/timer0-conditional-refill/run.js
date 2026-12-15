"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const [oracle,tmp]=process.argv.slice(2), root=path.resolve(__dirname,"../.."),base=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const rom=Buffer.alloc(0x4000,255),vectors=[],cart=path.join(tmp,"synth.gba"),list=path.join(tmp,"vectors");
rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
for(const placement of [0x400,0x1800])for(const thumb of [0,1])
for(const condition of [0,1])for(const work of [2,10]){
    let p=placement+(thumb*4+condition*2+(work===10))*0x100;
    const key=(base+p)|thumb;
    const emit=(arm,t)=>{if(thumb){rom.writeUInt16LE(t,p);p+=2;}else{rom.writeUInt32LE(arm,p);p+=4;}};
    const nop=()=>emit(0xe1a08008,0x46c0);
    for(let j=0;j<6;j++)nop();
    emit(0xe1d120b0,0x880a);emit(0xe1c020b0,0x8002);
    for(let j=0;j<work;j++)nop();
    emit(0x0a000000+(condition<<28),0xd000+(condition<<8)); // BEQ/BNE over MOV
    emit(0xe3a04037,0x2437); // observable fallthrough-only marker
    emit(0xe1d120b0,0x880a);emit(0xe1c020b2,0x8042);
    emit(0xe1c030b4,0x8083);emit(0xeafffffe,0xe7fe);
    for(const z of [0,1])vectors.push({key,thumb,condition,work,z,taken:condition===0?z===1:z===0});
}
fs.writeFileSync(cart,rom);
fs.writeFileSync(list,vectors.map(v=>v.key.toString(16)+" "+v.z+" "+v.work).join("\n")+"\n");
const profile=path.join(tmp,"profile"),src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
fs.writeFileSync(profile,JSON.stringify({seeds:[...new Set(vectors.map(v=>v.key))],relocations:[],observed:[]}));
const p=out=>out.split("\n").map(row=>row.split(" ").map(Number));
const runs=[0,4,16].flatMap(wait=>[0x02000000,0x03000000].map(bank=>{
    const args=[String(wait),"0x"+bank.toString(16)];
    return {wait,bank,args,stock:p(run(oracle,[cart,list,...args]))};
}));
const opts=["--cart-fetch-timing","--observe-halfword-boundaries","--observe-halfword-bus-timing",
    ...(process.env.DISABLE_REFILL==="1"?[]:["--observe-thumb-branch-refill","--observe-arm-branch-refill","--observe-arm-call-refill"])];
const generated=path.join(tmp,"gen"),classes=path.join(tmp,"classes");
const audit=path.join(tmp,"audit.json");
run(process.execPath,["tools/recompiler.js",cart,"2048","--profile",profile,"--audit",audit,
    "--java-dir",generated,"--no-cartridge",...opts]);
const report=JSON.parse(fs.readFileSync(audit,"utf8"));
assert.equal(report.findings.missingStaticEdges,0,"fixture has no missing static edges");
assert.equal(report.findings.unloweredSites,0,"fixture has no unlowered instructions");
assert.equal(report.budgetReached,false,"fixture stayed below translation budget");
fs.unlinkSync(cart);
fs.mkdirSync(classes);
run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
    "-d",classes,...src(generated),...src(path.join(root,"java/src/com/gba2apk/game")),path.join(__dirname,"Probe.java")]);
let mismatch=0,collapsed=0;const discrepancies=new Map();
for(const {wait,bank,args,stock} of runs){
    const guest=p(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ConditionalTimerRefillProbe",list,...args]));
    assert.equal(stock.length,vectors.length);assert.equal(guest.length,vectors.length);
    const first=wait===4?4:5,next=wait===16?2:3;
    for(let i=0;i<vectors.length;i++){
        const v=vectors[i], [a,b,pathStock,cost]=stock[i],[x,y,pathJava]=guest[i];
        const ordinal=v.thumb?1:2, seq=ordinal*next, refill=2*seq+(first-next);
        assert.equal(cost,seq+(v.taken?refill:0),"exact stock branch-step formula");
        assert.equal(pathStock,v.taken?0:0x37);
        assert.equal(pathJava,pathStock,"detached Java follows exactly the right branch");
        assert(a>=0x4000&&b>a&&x>=0x4000&&y>=x,"valid active Timer0 samples "+JSON.stringify({...v,a,b,x,y}));
        if(y===x)collapsed++;
        const diff=(b-a)-(y-x);
        const k=[v.thumb?"Thumb":"ARM",v.taken?"taken":"not-taken"].join("/");
        if(diff){mismatch++;if(!discrepancies.has(k))discrepancies.set(k,new Set());discrepancies.get(k).add(diff);}
        console.log(JSON.stringify({...v,wait,bank,stock:b-a,java:y-x,diff,cost}));
    }
}
if(process.env.EXPECT_EXACT==="1"){
    assert.equal(mismatch,0,"all observed Timer0 intervals match stock");
    assert.equal(collapsed,0,"no distinct timer reads collapse");
}
if(process.env.EXPECT_BASELINE_GAP==="1"){
    assert.equal(mismatch,vectors.length*runs.length,"baseline timed path differences");
    assert.equal(collapsed,vectors.length*runs.length/2,"baseline not-taken zero deltas");
}
console.log("GBA_TIMER_CONDITIONAL_STOCK_BRANCH_AND_DETACHED_PATHS_OK",vectors.length*runs.length,
    "timing mismatches:",mismatch,"collapsed:",collapsed,[...discrepancies].map(([k,v])=>k+":"+[...v].sort((a,b)=>a-b).join("/")).join(" "));
