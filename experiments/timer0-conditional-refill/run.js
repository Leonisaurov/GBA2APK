"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const [oracle,tmp]=process.argv.slice(2), root=path.resolve(__dirname,"../.."),base=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const wide=process.env.ALL_CONDITIONS==="1",backward=process.env.BACKWARD==="1";
const skip=Number(process.env.SKIP_INSTRUCTIONS||"1");
const extraLandingNop=process.env.EXTRA_LANDING_NOP==="1";
const badSuffix=process.env.PARTIAL_SUFFIX_CONTROL||"";
const probeBoundary=process.env.PROBE_BOUNDARY_REFILL==="1";
const deferStraddle=process.env.DEFER_STRADDLE_CREDIT==="1";
const fetchBoundary=process.env.FETCH_BOUNDARY_CONTROL||"";
const straddle=fetchBoundary==="straddle", rejoinStraddle=fetchBoundary==="rejoin-straddle";
assert(!fetchBoundary||(["interior","aligned","crossing","straddle","rejoin-straddle"].includes(fetchBoundary)
    &&backward&&!wide&&!extraLandingNop&&!badSuffix),"fetch boundary needs a bounded backward witness");
assert(!probeBoundary||fetchBoundary,"probe requires a boundary witness");
assert(!deferStraddle||(probeBoundary&&(straddle||rejoinStraddle)
    &&process.env.CHECK_PROBE_FENCES!=="1"),"deferred credit model needs a straddling interval");
assert(!badSuffix||((badSuffix==="arm"||badSuffix==="thumb")&&backward&&!wide&&!extraLandingNop),
    "partial suffix control needs one ISA in the bounded backward witness");
let changedSuffixes=0;
assert(!extraLandingNop||(backward&&!wide),"extra landing instruction is a bounded rejection fixture");
assert([1,3,7].includes(skip)&&(!backward||skip===1),"unsupported skip width");
const rom=Buffer.alloc(fetchBoundary?0x220000:wide?0x10000:0x4000,255),vectors=[],cart=path.join(tmp,"synth.gba"),list=path.join(tmp,"vectors");
rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
function conditionFromFlags(cond,flags){
    const n=(flags&8)!==0,z=(flags&4)!==0,c=(flags&2)!==0,v=(flags&1)!==0;
    return [z,!z,c,!c,n,!n,v,!v,c&&!z,!c||z,n===v,n!==v,!z&&n===v,z||n!==v][cond];
}
const conditions=wide?Array.from({length:14},(_,i)=>i):[0,1];
const boundaryBranches=[];
for(const placement of wide?[0x400,0x6000]:[0x400,0x1800])for(const thumb of [0,1])
for(const condition of conditions)for(const work of [2,10]){
    let p=placement+(thumb*(2*conditions.length)+condition*2+Number(work===10))*0x100;
    const width=thumb?2:4;
    if(fetchBoundary){
        const page=(vectors.length/2+1)*0x20000;
        p=page+(fetchBoundary==="interior"?0x400:fetchBoundary==="crossing"?-4*width:straddle?-width:rejoinStraddle?-(15+work)*width:0);
    }
    const before=p;
    if(backward)p+=4*width;
    const key=(base+p)|thumb;
    const emit=(arm,t)=>{if(thumb){rom.writeUInt16LE(t,p);p+=2;}else{rom.writeUInt32LE(arm,p);p+=4;}};
    const nop=()=>emit(0xe1a08008,0x46c0);
    for(let j=0;j<6;j++)nop();
    emit(0xe1d120b0,0x880a);emit(0xe1c020b0,0x8002);
    for(let j=0;j<work;j++)nop();
    const branch=p;
    const signedWords=(target,at)=>(target-at-2*width)/width;
    const offset=backward?signedWords(before,branch):skip-1;
    emit((0x0a000000|(condition<<28)|(offset&0xffffff))>>>0,0xd000+(condition<<8)+(offset&255));
    emit(0xe3a04037,0x2437); // fallthrough-only marker
    for(let j=1;j<skip;j++)nop();
    const readAgain=p;
    if(backward){
        // The earlier target is visited once, then jumps to the observation.
        p=before;
        emit(0xe3a0405a,0x245a);
        if(extraLandingNop)nop();
        const skip=signedWords(readAgain,p);
        if(fetchBoundary)boundaryBranches.push(
            {isa:thumb?"Thumb":"Arm",source:base+branch,target:base+before},
            {isa:thumb?"Thumb":"Arm",source:base+p,target:base+readAgain});
        emit((0xea000000|(skip&0xffffff))>>>0,0xe000+(skip&0x7ff));
        p=readAgain;
    }
    emit(0xe1d120b0,0x880a);emit(0xe1c020b2,0x8042);
    const badThisSuffix=badSuffix&&placement===0x1800&&condition===1&&work===10&&thumb===Number(badSuffix==="thumb");
    if(badThisSuffix){
        // After the second sample but before its completion sentinel: valid,
        // behavior-preserving MOV, deliberately outside the existing scalar
        // timing grammar (which only admits the R8 self-move).
        emit(0xe1a09009,0x46c9);
        changedSuffixes++;
    }
    emit(0xe1c030b4,0x8083);emit(0xeafffffe,0xe7fe);
    for(const flags of wide?Array.from({length:16},(_,i)=>i):[0,4])
        vectors.push({key,thumb,condition,work,flags,taken:conditionFromFlags(condition,flags),
            ...(badSuffix?{suffixExtra:badThisSuffix?1:0}:{})});
}
assert.equal(changedSuffixes,badSuffix?1:0,"mutate one shared suffix, not every backward site");
fs.writeFileSync(cart,rom);
fs.writeFileSync(list,vectors.map(v=>v.key.toString(16)+" "+v.flags+" "+v.work+" "+skip+(badSuffix?" "+v.suffixExtra:"")).join("\n")+"\n");
const profile=path.join(tmp,"profile"),src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
fs.writeFileSync(profile,JSON.stringify({seeds:[...new Set(vectors.map(v=>v.key))],relocations:[],observed:[]}));
const p=out=>out.split("\n").map(row=>row.split(" ").map(Number));
const runs=[0,4,16].flatMap(wait=>[0x02000000,0x03000000].map(bank=>{
    const args=[String(wait),"0x"+bank.toString(16)];
    return {wait,bank,args,stock:p(run(oracle,[cart,list,...args]))};
}));
const opts=["--cart-fetch-timing","--observe-halfword-boundaries","--observe-halfword-bus-timing",
    ...(process.env.DISABLE_REFILL==="1"?[]:["--observe-thumb-branch-refill","--observe-arm-branch-refill","--observe-arm-call-refill"])];
const admitBackward=process.env.ADMIT_BACKWARD_REFILL==="1";
assert(!admitBackward||(backward&&process.env.DISABLE_REFILL!=="1"),"backward admission requires backward witness/refill");
assert(!badSuffix||admitBackward,"partial suffix control requires explicit backward admission");
assert(!fetchBoundary||admitBackward,"fetch boundary needs explicit backward admission");
if(admitBackward)opts.push("--observe-backward-branch-refill");
const generated=path.join(tmp,"gen"),classes=path.join(tmp,"classes");
const audit=path.join(tmp,"audit.json");
const traceGates=process.env.TRACE_BACKWARD_GATES==="1";
assert(!traceGates||(backward&&!wide&&!admitBackward&&process.env.DISABLE_REFILL!=="1"),"trace requires the bounded backward witness");
const translation=run(process.execPath,[...(traceGates?["--require",path.join(__dirname,"trace-gates.js")]:[]),
    "tools/recompiler.js",cart,"2048","--profile",profile,"--audit",audit,
    "--java-dir",generated,"--no-cartridge",...opts]);
if(traceGates){
    const prefix="GBA_TIMER_CUT_GATE ";
    const rows=translation.split("\n").filter(line=>line.startsWith(prefix)).map(line=>JSON.parse(line.slice(prefix.length)));
    const keys=[...new Set(vectors.map(v=>v.key))];
    assert.equal(rows.length,keys.length,"one cut decision per backward fixture");
    assert.equal(new Set(rows.map(row=>row.key)).size,keys.length,"unique cut decisions");
    for(const key of keys){
        const row=rows.find(r=>r.key===key);
        assert(row&&row.targetOwner&&row.exactLowering&&row.backwardBranches===1&&row.target<row.branch,"exact lifted branch and owner");
        assert.equal(row.refillGate,"forward-only");
        assert.equal(row.conditionalRefill,false);
        assert.equal(row.cut,"instruction-shape");
        assert.equal(row.at,row.branch);
        assert(row.overlap>row.branch,"a canonical owner overlaps the fallthrough suffix");
        console.log(prefix+JSON.stringify(row));
    }
}
if(traceGates||extraLandingNop&&admitBackward||badSuffix){
    const plain=path.join(tmp,"gen-plain"),plainAudit=path.join(tmp,"audit-plain.json");
    const defaultOutput=run(process.execPath,["tools/recompiler.js",cart,"2048","--profile",profile,
        "--audit",plainAudit,"--java-dir",plain,"--no-cartridge",
        ...opts.filter(flag=>flag!=="--observe-backward-branch-refill")]);
    assert(!defaultOutput.includes("GBA_TIMER_CUT_GATE "),"default output has no gate trace");
    assert(fs.readFileSync(plainAudit).equals(fs.readFileSync(audit)),"comparison preserves audit bytes");
    const files=fs.readdirSync(generated).sort();
    assert.deepEqual(fs.readdirSync(plain).sort(),files,"comparison preserves Java file list");
    for(const file of files)
        assert(fs.readFileSync(path.join(plain,file)).equals(fs.readFileSync(path.join(generated,file))),
            "comparison preserves generated Java bytes: "+file);
    if(traceGates)console.log("GBA_TIMER_CUT_TRACE_NONINTERFERENCE_OK",new Set(vectors.map(v=>v.key)).size);
    else if(badSuffix)console.log("GBA_TIMER_BACKWARD_PARTIAL_SUFFIX_FALLBACK_OK",badSuffix,changedSuffixes,
        new Set(vectors.map(v=>v.key)).size-1);
    else console.log("GBA_TIMER_BACKWARD_LONG_LANDING_REFUSED_OK",new Set(vectors.map(v=>v.key)).size);
}
if(fetchBoundary){
    const emitted=new Set(src(generated).flatMap(file=>Array.from(
        fs.readFileSync(file,"utf8").matchAll(/g\.observed(Arm|Thumb)Branch\((0x[0-9a-f]+), (0x[0-9a-f]+)\);/g),
        ([,isa,source,target])=>[isa,Number(source),Number(target)].join(":"))));
    assert.equal(boundaryBranches.length,32,"two branch witnesses at each of 16 locations");
    for(const {isa,source,target} of boundaryBranches){
        assert(emitted.has([isa,source,target].join(":")),"the compiler emitted the hook; only runtime can fence it");
        if(rejoinStraddle){
            const w=isa==="Arm"?4:2, mask=0x1ffff;
            assert.equal(((target^(target+w))&~mask)!==0,source<target,
                "only the unconditional rejoin target straddles");
            assert.equal((source^target)&~mask,0,"branch starts and lands on the same page");
        }
        if(straddle){
            const w=isa==="Arm"?4:2, align=0x1ffff;
            assert(source>target?(target&align)===0x20000-w:(source&align)===0&&(target&align)!==0);
            assert.equal(((target^(target+w))&~align)!==0,source>target,"only conditional target fetch slots straddle");
        }
    }
}
const report=JSON.parse(fs.readFileSync(audit,"utf8"));
assert.equal(report.findings.missingStaticEdges,0,"fixture has no missing static edges");
assert.equal(report.findings.unloweredSites,0,"fixture has no unlowered instructions");
assert.equal(report.budgetReached,false,"fixture stayed below translation budget");
fs.unlinkSync(cart);
fs.mkdirSync(classes);
const runtime=src(path.join(root,"java/src/com/gba2apk/game"));
if(deferStraddle){
    const game=runtime.findIndex(file=>path.basename(file)==="Game.java");
    const original=runtime[game];
    runtime[game]=path.join(tmp,"Game.java");
    fs.writeFileSync(runtime[game],require("./defer-straddle-credit")(fs.readFileSync(original,"utf8")));
}
run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
    "-d",classes,...src(generated),...runtime,path.join(__dirname,"Probe.java")]);
if(process.env.CHECK_PROBE_FENCES==="1"){
    const result=run(java,["-Xmx96m","-XX:ActiveProcessorCount=2","-XX:-UsePerfData",
        "-cp",classes,"com.gba2apk.game.ConditionalTimerRefillProbe","--quiet-fences"]);
    assert.equal(result,"GBA_TIMER_REFILL_QUIET_FENCES_OK 60");
    console.log(result);
}
let mismatch=0,collapsed=0,untaken=0,backwardPairs=0,backwardPairMismatches=0;const discrepancies=new Map();
for(const {wait,bank,args,stock} of runs){
    const guest=p(run(java,["-Xmx96m","-XX:ActiveProcessorCount=2","-XX:-UsePerfData",
        "-cp",classes,"com.gba2apk.game.ConditionalTimerRefillProbe",list,...args,...(probeBoundary?["boundary-refill"]:[])]));
    assert.equal(stock.length,vectors.length,"stock result count");
    assert.equal(guest.length,vectors.length,
        "detached Java result count, nonnumeric lines: "+JSON.stringify(guest.filter(row=>row.some(Number.isNaN))));

    const first=wait===4?4:5,next=wait===16?2:3;
    for(let i=0;i<vectors.length;i++){
        const v=vectors[i], [a,b,pathStock,cost,rejoinCost]=stock[i],[x,y,pathJava]=guest[i];
        const ordinal=v.thumb?1:2, seq=ordinal*next, refill=2*seq+(first-next);
        assert.equal(cost,seq+(v.taken?refill:0),"exact stock branch-step formula");
        if(rejoinStraddle&&v.taken)
            assert.equal(rejoinCost,seq+refill,"stock rejoin consumes both prepaid slots at one step");
        assert.equal(pathStock,v.taken?(backward?0x5a:0):0x37);
        assert.equal(pathJava,pathStock,"detached Java follows exactly the right branch");
        assert(a>=0x4000&&b>a&&x>=0x4000&&y>=x,"valid active Timer0 samples "+JSON.stringify({...v,a,b,x,y}));
        if(y===x)collapsed++;
        if(!v.taken)untaken++;
        if(!wide&&!backward&&!v.taken&&skip>1){
            // The adjacent vector changes only Z, so the independent cycle
            // difference is branch refill minus the skipped sequential fetches.
            const peer=i^1;
            assert(vectors[peer].taken&&vectors[peer].key===v.key);
            const [sa,sb]=stock[peer],[ja,jb]=guest[peer];
            const paired=refill-skip*seq;
            assert.equal((sb-sa)-(b-a),paired,"stock paired skip distance");
            if(process.env.EXPECT_EXACT==="1")
                assert.equal((jb-ja)-(y-x),paired,"detached Java paired skip distance");
        }
        if(backward&&!v.taken){
            // Compare only states of the same instruction. A wide case can
            // pair with any taken NZCV pattern: neither the MOV nor the
            // unconditional rejoin depends on flags or sets them.
            const group=wide?i-v.flags:i&~1;
            const takenFlags=wide?vectors.slice(group,group+16).findIndex(candidate=>candidate.taken):0;
            assert(takenFlags>=0,"taken flags for this selector");
            const peer=wide?group+takenFlags:i^1;
            assert(peer>=0&&vectors[peer].taken&&vectors[peer].key===v.key,"paired backward flags");
            const [sa,sb]=stock[peer],[ja,jb]=guest[peer];
            const expected=seq+2*refill+(extraLandingNop?seq:0);
            assert.equal((sb-sa)-(b-a),expected,"stock backward taken-path overhead");
            backwardPairs++;
            if((jb-ja)-(y-x)!==expected)backwardPairMismatches++;
        }
        const diff=(b-a)-(y-x);
        if(fetchBoundary){
            // Before the second read, generic Java accounting includes the
            // landing's nonsequential fee (first - next), not the fee for
            // fetching that upcoming read. At an aligned landing only the
            // conditional charge is fenced; crossing fences both charges.
            // Without the probe, straddling credits generic page entry twice
            // rather than accounting for the conditional refill. With the
            // probe, both prepaid slots use the first target's region and
            // the upcoming generic page entry is credited once.
            // If only the rejoin straddles, the final-slot instruction is
            // itself the measured read. The premium of the following slot
            // is not yet in this interval, so the probe's early credit
            // is exposed as precisely first-next cycles missing.
            const missing=rejoinStraddle?refill:straddle?refill-2*(first-next):fetchBoundary==="aligned"?refill-(first-next):
                fetchBoundary==="crossing"?2*refill-(first-next):0;
            const expectedGap = !v.taken ? 0 : !probeBoundary ? missing : rejoinStraddle&&!deferStraddle ? first-next : 0;
            assert.equal(diff,expectedGap,"exact boundary charge "+JSON.stringify({...v,wait,bank}));
            assert(y>x,"the boundary fence does not collapse observations");
        }
        const k=[v.thumb?"Thumb":"ARM",v.taken?"taken":"not-taken"].join("/");
        if(diff){mismatch++;if(!discrepancies.has(k))discrepancies.set(k,new Set());discrepancies.get(k).add(diff);}
        if(!wide||diff||process.env.VERBOSE==="1")
            console.log(JSON.stringify({...v,wait,bank,stock:b-a,java:y-x,diff,cost}));
    }
}
if(fetchBoundary){
    assert.equal(mismatch,fetchBoundary==="interior"||probeBoundary&&(!rejoinStraddle||deferStraddle)?0:backwardPairs);
    console.log("GBA_TIMER_FETCH_BOUNDARY_CONTROL_OK",fetchBoundary,vectors.length*runs.length,
        "guarded taken intervals:",mismatch);
}
if(deferStraddle||process.env.EXPECT_EXACT==="1"){
    assert.equal(mismatch,0,"all observed Timer0 intervals match stock");
    assert.equal(collapsed,0,"no distinct timer reads collapse");
    if(deferStraddle)console.log("GBA_TIMER_DEFERRED_STRADDLE_CREDIT_MODEL_OK",fetchBoundary,vectors.length*runs.length);
}
if(process.env.EXPECT_BASELINE_GAP==="1"){
    assert(!backward,"baseline assertion was calibrated for forward branches");
    assert.equal(mismatch,vectors.length*runs.length,"baseline timed path differences");
    assert.equal(collapsed,untaken,"baseline not-taken zero deltas");
}
if(backward){
    assert.equal(backwardPairs,wide?5376:96);
    console.log("GBA_TIMER_BACKWARD_PATH_OVERHEAD",backwardPairs,
        "detached timing mismatches:",backwardPairMismatches);
}
assert.equal(vectors.length*runs.length,wide?10752:192);
console.log("GBA_TIMER_CONDITIONAL_STOCK_BRANCH_AND_DETACHED_PATHS_OK",vectors.length*runs.length,
    backward?"backward":"forward","skipped:",skip,"timing mismatches:",mismatch,"collapsed:",collapsed,[...discrepancies].map(([k,v])=>k+":"+[...v].sort((a,b)=>a-b).join("/")).join(" "));
