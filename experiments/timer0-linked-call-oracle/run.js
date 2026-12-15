"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const [oracle,tmp]=process.argv.slice(2),root=path.resolve(__dirname,"../..");
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const rom=Buffer.alloc(0x4000,255),vectors=[],cart=path.join(tmp,"synthetic.gba"),list=path.join(tmp,"vectors");
rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
const base=0x08000000;
for(const placement of [0x400,0x1800])for(const thumb of [0,1])for(const work of [2,8])for(const link of [0,1]){
    const start=placement+thumb*0x400+Number(work===8)*0x200+link*0x100;
    let p=start,callee=start+0x80;
    const emit=(arm,t)=>{
        if(thumb){rom.writeUInt16LE(t,p);p+=2;}
        else{rom.writeUInt32LE(arm,p);p+=4;}
    };
    const nop=()=>emit(0xe1a08008,0x46c0);
    for(let i=0;i<6;i++)nop();
    emit(0xe1d120b0,0x880a);emit(0xe1c020b0,0x8002);
    for(let i=0;i<work;i++)nop();
    const call=p, displacement=callee-call-(thumb?4:8);
    if(link){
        emit((0xeb000000|(displacement>>2))>>>0,0xf000|((displacement>>12)&0x7ff));
        if(thumb)emit(0,0xf800|((displacement>>1)&0x7ff));
    }else{
        nop();if(thumb)nop();
    }
    const ret=(base+p)|thumb;
    for(let i=0;i<work;i++)nop();
    emit(0xe1d120b0,0x880a);emit(0xe1c020b2,0x8042);
    emit(0xe1c030b4,0x8083);
    const stop=(base+p)|thumb;
    emit(0xeafffffe,0xe7fe);
    p=callee;
    for(let i=0;i<work;i++)nop();
    emit(0xe1a0400e,0x4674); // Capture architectural LR before returning.
    emit(0xe12fff1e,0x4770);
    vectors.push({key:(base+start)|thumb,thumb,work,link,ret,stop});
}
fs.writeFileSync(cart,rom);
fs.writeFileSync(list,vectors.map(v=>[v.key.toString(16),v.work,v.link,v.stop.toString(16)].join(" ")).join("\n")+"\n");
const profile=path.join(tmp,"profile");
fs.writeFileSync(profile,JSON.stringify({seeds:vectors.map(v=>v.key),relocations:[],observed:[]}));
const parse=out=>out.split("\n").map(row=>row.split(" ").map(Number));
const runs=[0,4,16].flatMap(wait=>[0x02000000,0x03000000].map(out=>{
    const args=[String(wait),"0x"+out.toString(16)];
    return {wait,out,args,stock:parse(run(oracle,[cart,list,...args]))};
}));
const generated=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),audit=path.join(tmp,"audit.json");
const flags=["--cart-fetch-timing","--observe-halfword-boundaries","--observe-halfword-bus-timing",
    "--observe-thumb-branch-refill","--observe-arm-branch-refill","--observe-arm-call-refill"];
run(process.execPath,["tools/recompiler.js",cart,"2048","--profile",profile,"--audit",audit,
    "--java-dir",generated,"--no-cartridge",...flags]);
const report=JSON.parse(fs.readFileSync(audit,"utf8"));
assert.equal(report.findings.missingStaticEdges,0);
assert.equal(report.findings.unloweredSites,0);
assert.equal(report.budgetReached,false);
fs.unlinkSync(cart);
fs.mkdirSync(classes);
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
    "-d",classes,...src(generated),...src(path.join(root,"java/src/com/gba2apk/game")),path.join(__dirname,"Probe.java")]);
let count=0,mismatch=0,collapsed=0,noCall=0;
const deviations=new Map();
for(const {wait,out,args,stock} of runs){
    const guest=parse(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.LinkedCallTimerProbe",list,...args]));
    const n16=wait===4?4:5,s16=wait===16?2:3;
    assert.equal(stock.length,vectors.length);assert.equal(guest.length,vectors.length);
    for(let i=0;i<vectors.length;i++){
        const v=vectors[i],[a,b,lr,cost,returnCost]=stock[i],[x,y,translatedLr]=guest[i];
        assert.equal(lr,v.link?v.ret:0,"stock LR and no-call control");
        assert.equal(translatedLr,lr,"detached Java architectural LR");
        assert(a>=0x4000&&b>a&&x>=0x4000&&y>=x,"valid active Timer0 samples");
        const diff=(b-a)-(y-x);
        ++count;
        const branchWidth=v.thumb?1:2;
        const refill=(2*branchWidth-1)*s16+n16;
        assert.equal(cost,2*s16+(v.link?refill:0),"stock cost of same-width call/no-call pair");
        assert.equal(returnCost,v.link?branchWidth*s16+refill:0,"stock cost of BX LR");
        if(!v.link){
            ++noCall;
            assert.equal(diff,0,"no-call control reached both timer reads exactly");
        }
        if(x===y)++collapsed;
        if(diff){
            ++mismatch;
            const k=(v.thumb?"Thumb":"ARM")+(v.link?"/linked":"/control");
            if(!deviations.has(k))deviations.set(k,new Set());
            deviations.get(k).add(diff);
        }
        console.log(JSON.stringify({...v,wait,out,native:b-a,java:y-x,diff,cost,returnCost}));
    }
}
assert.equal(count,96);
assert.equal(noCall,48);
assert.equal(collapsed,0);
if(process.env.EXPECT_BASELINE_GAP==="1")assert.equal(mismatch,44,"known linked-call timing gap");
if(process.env.EXPECT_EXACT==="1")assert.equal(mismatch,0,"all Timer0 intervals match stock");
console.log("GBA_TIMER_LINKED_CALL_DETACHED_LR_AND_CONTROL_OK",count,"timing mismatches:",mismatch,
    "collapsed:",collapsed,[...deviations].map(([k,v])=>k+":"+[...v].sort((a,b)=>a-b).join("/")).join(" "));
