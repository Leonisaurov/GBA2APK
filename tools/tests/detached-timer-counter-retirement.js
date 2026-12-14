"use strict";
// Classifies a bounded scheduler gap. No claim of matching elapsed CPU cycles.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass the pinned stock mGBA oracle binary");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-timer-retirement-"));
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const cases=[],rom=Buffer.alloc(0x4000,255),B=0x08000000;
rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
const callMatrix=process.env.TIMER_COUNTER_CALL_MATRIX==="1",sentinelLr=0x12345678;
function sequence(p,work,thumb,split,link=0){
    const c={key:B+p+thumb,work,thumb,split,link,lr:sentinelLr};
    cases.push(c);
    const emit=(arm,t)=>{
        if(thumb){rom.writeUInt16LE(t,p);p+=2;}
        else{rom.writeUInt32LE(arm,p);p+=4;}
    };
    const nop=()=>emit(0xe1a08008,0x46c0);
    for(let n=0;n<6;n++)nop(); // let the cold enable edge settle before the first read
    for(let i=0;i<3;i++){
        emit(0xe1d120b0,0x880a); // LDRH r2, [r1]
        emit(0xe1c020b0+2*i,0x8002+(i<<6)); // STRH r2, [r0,#2*i]
        if(i<2){
            for(let n=0;n<work;n++)nop();
            if(split){
                if(link)c.lr=B+p+4;
                emit(link?0xeb000000:0xea000000,0xe000);nop();
            }
        }
    }
    emit(0xe1c030b6,0x80c3); // completion marker
    emit(0xeafffffe,0xe7fe);
}
for(const site of [0x400,0x1800])for(const thumb of [0,1])
for(const work of [2,6,10])for(const split of [0,1])
    sequence(site+((thumb*3+[2,6,10].indexOf(work))*2+split)*0x100,work,thumb,split);
if(callMatrix)for(const site of [0x2800,0x3000])for(const [i,work] of [2,6,10].entries())
    sequence(site+i*0x100,work,0,1,1);
// These PC-dependent moves are valid instructions, but not approved
// by this recognizer. A valid LDRH later in the block must not cause a cut.
rom.writeUInt32LE(0xe1a0800f,0x2600); // MOV r8, pc
rom.writeUInt32LE(0xe1d120b0,0x2604);
rom.writeUInt32LE(0xe1c020b0,0x2608);
rom.writeUInt32LE(0xeafffffe,0x260c);
rom.writeUInt16LE(0x46f8,0x2700); // MOV r8, pc
rom.writeUInt16LE(0x880a,0x2702);
rom.writeUInt16LE(0x8002,0x2704);
rom.writeUInt16LE(0xe7fe,0x2706);
const parse=out=>out.split("\n").map(row=>row.split(" ").map(Number));
const delta=([a,b,c])=>[b-a,c-b];
try{
    const cart=path.join(tmp,"orig.gba"),profile=path.join(tmp,"profile"),vectors=path.join(tmp,"vectors");
    const probe=path.join(tmp,"TimerCounterRetirement.java");
    fs.writeFileSync(cart,rom);
    fs.writeFileSync(vectors,cases.map(c=>c.key.toString(16)+" "+c.work+" "+c.split).join("\n")+"\n");
    fs.writeFileSync(profile,JSON.stringify({seeds:[...cases.map(c=>c.key),B+0x2600,B+0x2701],relocations:[],observed:[]}));
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
final class TimerCounterRetirement {
    private static int[] busGate(boolean observed,int[] row){
        int wait=row[0],dma=row[1],ime=row[2],address=row[3],store=row[4];
        Game g=new Game(new byte[0]);
        g.wh(0x04000204,wait);g.wh(0x040000ba,dma);g.wh(0x04000208,ime);
        g.wh(0x04000100,0x4000);g.wh(0x04000102,0x80);
        g.wh(0x02000100,0x4321);
        g.startFetchBlock();g.fetchTick(0x08000600,4);
        int value=-1;
        if(store!=0){
            if(observed)g.observed_bus_wh(address,0x9876);else g.wh(address,0x9876);
        }else value=observed?g.observed_bus_ldrh(address):g.ldrh(address);
        g.fetchTick(0x08000604,4);
        return new int[]{g.endFetchBlock(),value,g.rh(0x02000100)};
    }
    private static void guards(){
        int timer=0x04000100,work=0x02000100;
        int[][] deny={{0x4000,0,0,timer,0},{12,0,0,timer,0},{0,0xa000,0,timer,0},
            {0,0,1,timer,0},{0,0,0,timer+4,0},{0,0,0,work+1,1}};
        for(int[] row:deny)if(!java.util.Arrays.equals(busGate(false,row),busGate(true,row)))
            throw new AssertionError("timing gate not quiet "+java.util.Arrays.toString(row));
        int[] plain={0,0,0,timer,0},p=busGate(false,plain),q=busGate(true,plain);
        if(q[0]!=p[0]+4||q[1]!=p[1])throw new AssertionError("proved timer read positive missing");
    }
    private static int refillGate(boolean observed,int wait,int ime,int source,int target,int width){
        return refillGate(observed,wait,ime,source,target,width,false);
    }
    private static int refillGate(boolean observed,int wait,int ime,int source,int target,int width,boolean arm){
        Game g=new Game(new byte[0]);
        g.CPSR=width==2?0xff:0xdf;
        g.wh(0x04000204,wait);g.wh(0x04000208,ime);
        g.startFetchBlock();g.fetchTick(source,width);
        if(observed){if(arm)g.observedArmBranch(source,target);else g.observedThumbBranch(source,target);}
        g.fetchTick(target,width);
        return g.endFetchBlock();
    }
    private static void refillGuards(){
        int[][] deny={{0,0,0x08000600,0x08020008,2},{0,0,0x08000600,0x08000000,2},
            {0,0,0x0801fff0,0x0801fffe,2},{0x4000,0,0x08000600,0x08000800,2},
            {0,1,0x08000600,0x08000800,2},{0,0,0x08000600,0x08000800,4}};
        for(int[] row:deny)if(refillGate(false,row[0],row[1],row[2],row[3],row[4])!=
            refillGate(true,row[0],row[1],row[2],row[3],row[4]))
            throw new AssertionError("branch timing gate not quiet "+java.util.Arrays.toString(row));
        if(refillGate(true,0,0,0x08000600,0x08000800,2)-refillGate(false,0,0,0x08000600,0x08000800,2)!=6)
            throw new AssertionError("expected N+S charge with N-S credit");
    }
    private static void armRefillGuards(){
        int[][] deny={{0,0,0x08000600,0x08020008,4},{0,0,0x08000600,0x08000000,4},
            {0,0,0x0801fff0,0x0801fffc,4},{0x4000,0,0x08000600,0x08000800,4},
            {0,1,0x08000600,0x08000800,4},{0,0,0x08000600,0x08000800,2},
            {0,0,0x08000600,0x08000802,4},{0,0,0x08000600,0x02000800,4}};
        for(int[] row:deny)if(refillGate(false,row[0],row[1],row[2],row[3],row[4],true)!=
            refillGate(true,row[0],row[1],row[2],row[3],row[4],true))
            throw new AssertionError("ARM branch timing gate not quiet "+java.util.Arrays.toString(row));
        if(refillGate(true,0,0,0x08000600,0x08000800,4,true)-refillGate(false,0,0,0x08000600,0x08000800,4,true)!=12)
            throw new AssertionError("ARM expected N+S charge with N-S credit");
    }
    public static void main(String[] a)throws Exception{
        if(a.length>1&&a[1].equals("arm-refill-control")){guards();refillGuards();armRefillGuards();}
        if(a.length>1&&(a[1].equals("timed-control")||a[1].equals("refill-control")))guards();
        if(a.length>1&&a[1].equals("refill-control"))refillGuards();
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        for(String s:Files.readAllLines(Paths.get(a[0]))){
            int k=Integer.parseUnsignedInt(s.split(" ")[0],16),out=a.length==4?Integer.decode(a[3]):0x02000000,timer=0x04000100;
            Game g=new Game(new byte[0]);
            g.R[15]=k&~1;g.CPSR=0xdf|((k&1)<<5);
            g.R[0]=out;g.R[1]=timer;g.R[3]=0x1234;g.R[14]=0x12345678;
            if(a.length==4)g.wh(0x04000204,Integer.decode(a[2]));
            g.wh(timer,0x4000);g.wh(timer+2,0x80);
            g.stepLogicFrame(400000);
            if(g.rh(out+6)!=0x1234)throw new AssertionError("incomplete "+s);
            System.out.printf("%d %d %d %d%n",g.rh(out),g.rh(out+2),g.rh(out+4),g.R[14]);
            if(a.length>=2){
                // The very same dynamic halfword instructions must still
                // read real EWRAM when given a non-MMIO base.
                Game h=new Game(new byte[0]);
                h.R[15]=k&~1;h.CPSR=0xdf|((k&1)<<5);
                h.R[0]=out;h.R[1]=0x02000100;h.R[3]=0x1234;
                h.wh(0x02000100,0xabcd);
                h.stepLogicFrame(400000);
                if(h.rh(out)!=0xabcd||h.rh(out+2)!=0xabcd||h.rh(out+4)!=0xabcd||h.rh(out+6)!=0x1234)
                    throw new AssertionError("wrong dynamic EWRAM read "+s);
            }
        }
    }
}`);
    const stock=parse(run(oracle,[cart,vectors]));
    const busMatrix=process.env.TIMER_COUNTER_BUS_MATRIX==="1"?[0,4,0x10].flatMap(wait=>
        [0x02000000,0x03000000].map(dest=>{
            const args=[String(wait),"0x"+dest.toString(16)];
            const native=parse(run(oracle,[cart,vectors,...args]));
            assert.equal(native.length,cases.length);
            return {wait,dest,args,native};
        })):[];

    assert.equal(stock.length,cases.length);
    cases.forEach((c,i)=>{
        assert(stock[i].slice(0,3).every(n=>n>=0x4000&&n<0x4100),"stock sampled cold epoch "+c.key.toString(16)+" "+stock[i]);
        assert.equal(stock[i][3],c.lr,"native final LR");
        assert(delta(stock[i]).every(d=>d>c.work),"stock advances through each executed sequence");
    });
    const builds=[["ordinary",[]],["cart-fetch",["--cart-fetch-timing"]],
        ["timer-mmio-boundaries",["--cart-fetch-timing","--irq-timer-mmio-boundaries"]],
        ["halfword-boundaries",["--cart-fetch-timing","--observe-halfword-boundaries"]],
        ["halfword-bus-timing",["--cart-fetch-timing","--observe-halfword-boundaries","--observe-halfword-bus-timing"]],
        ["thumb-branch-refill",["--cart-fetch-timing","--observe-halfword-boundaries","--observe-halfword-bus-timing",
            "--observe-thumb-branch-refill"]],
        ["arm-thumb-branch-refill",["--cart-fetch-timing","--observe-halfword-boundaries","--observe-halfword-bus-timing",
            "--observe-thumb-branch-refill","--observe-arm-branch-refill"]]];
    if(busMatrix.length)builds.splice(0,builds.length-3);
    if(callMatrix)builds.push(["arm-call-refill",[...builds.at(-1)[1],"--observe-arm-call-refill"]]);
    for(let i=0;i<builds.length;i++){
        const gen=path.join(tmp,"gen"+i);
        run(process.execPath,["tools/recompiler.js",cart,"2048","--profile",profile,"--java-dir",gen,
            "--audit",path.join(tmp,"audit"+i+".json"),"--no-cartridge",...builds[i][1]]);
    }
    fs.unlinkSync(cart);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    let totalCollapsed=0;
    const armBranchBaseline=new Map();
    for(let i=0;i<builds.length;i++){
        const gen=path.join(tmp,"gen"+i),classes=path.join(tmp,"classes"+i);
        fs.mkdirSync(classes);
        run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),probe]);
        const callRefill=builds[i][0]==="arm-call-refill";
        const armRefill=callRefill||builds[i][0]==="arm-thumb-branch-refill";
        const refill=armRefill||builds[i][0]==="thumb-branch-refill";
        const timed=refill||builds[i][0]==="halfword-bus-timing";
        const observed=timed||builds[i][0]==="halfword-boundaries";
        if(observed){
            const code=src(gen).map(n=>fs.readFileSync(n,"utf8")).join("\n");
            for(const key of [B+0x2604,B+0x2608,B+0x2703,B+0x2705])
                assert(!code.includes("case 0x"+key.toString(16)+":"),"unsafe continuation emitted");
        }
        const guest=parse(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.TimerCounterRetirement",vectors,
            ...(observed?[armRefill?"arm-refill-control":refill?"refill-control":timed?"timed-control":"ewram-control"]:[])]));
        assert.equal(guest.length,cases.length);
        let flat=0;
        for(let j=0;j<cases.length;j++){
            const c=cases[j],jd=delta(guest[j]);
            assert(guest[j].slice(0,3).every(n=>n>=0x4000&&n<0x4100),"Java sampled cold epoch");
            assert.equal(guest[j][3],c.lr,"Java final LR");
            // In known-gap mode preserve a positive process exit but explicitly report the
            // mismatch. Strict mode requires positive deltas, not exact hardware-cycle parity.
            if(!c.split&&jd.every(d=>d===0))flat++;
            else assert(jd.every(d=>d>0),"split control or partial change must advance");
            console.log(JSON.stringify({build:builds[i][0],...c,stock:delta(stock[j]),java:jd}));
        }
        if(observed){
            assert.equal(flat,0,"new opt-in must preserve timer progress");
            const residual=new Set(),branchResiduals=new Set();
            for(const {wait,dest,args,native} of busMatrix){
                const jrows=parse(run(java,["-Xmx96m","-cp",classes,
                    "com.gba2apk.game.TimerCounterRetirement",vectors,armRefill?"arm-refill-control":refill?"refill-control":timed?"timed-control":"ewram-control",...args]));
                assert.equal(jrows.length,cases.length);
                for(let j=0;j<cases.length;j++){
                    const c=cases[j],nd=delta(native[j]),jd=delta(jrows[j]);
                    const [load,store,scalar,b0,b1,lr]=native[j].slice(3);
                    assert.equal(lr,c.lr,"native final LR (matrix)");
                    assert.equal(jrows[j][3],c.lr,"Java final LR (matrix)");
                    assert(load>0&&store>0&&scalar>0&&nd.every(d=>d>0)&&jd.every(d=>d>0),"cold bus phase");
                    // Independent unbuffered ROM0 cost model: each memory
                    // access exchanges one sequential halfword fetch for a
                    // non-sequential one; LDRH has IO+load cost, STRH pays RAM.
                    const first=wait===4?4:5,next=wait===16?2:3;
                    const nominal=(c.thumb?1:2)*next,gap=first-next,
                        ramBeat=dest===0x02000000?3:1;
                    assert.deepEqual([load,store,scalar],[nominal+gap+2,nominal+gap+ramBeat,nominal]);
                    if(!c.split){
                        const count=(c.work+2)*nominal+2*gap+2+ramBeat;
                        assert.deepEqual(nd,[count,count],"stock merged read-to-read composition");
                    }else{
                        // B executes the ordinary fetch and fills both target
                        // pipeline slots (one first and one sequential fetch).
                        const refill=2*nominal+gap,b=nominal+refill;
                        assert.deepEqual([b0,b1],[b,b],"stock branch and two destination fetches");
                        const count=(c.work+2)*nominal+2*gap+2+ramBeat+b;
                        assert.deepEqual(nd,[count,count],"stock branch read-to-read composition");
                    }
                    const mismatch=nd.map((d,i)=>d-jd[i]);
                    if(!c.split){
                        if(timed)assert.deepEqual(jd,nd,"read-to-read parity for proved bus profiles");
                        mismatch.forEach(d=>residual.add(d));
                    }else{
                        const key=wait+":"+dest+":"+c.key;
                        if(!c.thumb){
                            if(timed&&!refill)armBranchBaseline.set(key,jd);
                            if(c.link&&callRefill)assert.deepEqual(jd,nd,"ARM BL refill parity");
                            else if(!c.link&&armRefill)assert.deepEqual(jd,nd,"ARM B refill parity");
                            else if(!armRefill&&refill)assert.deepEqual(jd,armBranchBaseline.get(key),"ARM branch behavior changed");
                        }else if(refill)assert.deepEqual(jd,nd,"Thumb B refill parity");
                        branchResiduals.add(mismatch.join("/"));
                    }
                    console.log(JSON.stringify({build:builds[i][0]+"-matrix",wait,dest,...c,
                        nativeInstructionCosts:{load,store,scalar,branch:[b0,b1]},stock:nd,java:jd,lr,mismatch}));
                }
            }
            if(busMatrix.length)console.log("APKC_GBA_TIMER_COUNTER_BUS_DIAGNOSTIC "+(cases.length*busMatrix.length)+
                " cases; "+builds[i][0]+" merged residuals "+[...residual].sort((a,b)=>a-b).join(",")+
                "; branch residual pairs "+[...branchResiduals].sort().join(","));
        }
        totalCollapsed+=flat;
        console.log(`APKC_GBA_TIMER_COUNTER_RETIREMENT_DIAGNOSTIC ${builds[i][0]} ${flat}/${cases.filter(c=>!c.split).length} merged paths collapsed`);
    }
    if(process.env.REQUIRE_TIMER_COUNTER_RETIREMENT==="1")assert.equal(totalCollapsed,0,"merged timer reads collapsed");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
