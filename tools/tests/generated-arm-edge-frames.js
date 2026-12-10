"use strict";
const assert=require("node:assert/strict"),{inspect}=require("../arm-closed-relative-table");
const B=0x08000000,u=x=>x>>>0;
const layouts=[
    {start:0x1c0,source:0x410,targets:[0x154,0x280],fallback:0x1a0,index:0,base:4,sc:1,out:5,ram:0x02000000,imm:0x402},
    {start:0x348,source:0x239,targets:[0x420,0x210,0x474],fallback:0x493,index:4,base:2,sc:10,out:6,ram:0x03000000,imm:0x403}
];
function armB(site,to,c){assert((to-site-8)%4===0);return u((c<<28)|0x0a000000|(((to-site-8)>>2)&0xffffff));}
function fixture(s){
    const rom=Buffer.alloc(0x620,0xff), data=(s.source+3)&~3,fallback=(s.fallback+3)&~3,
        n=s.targets.length, start=s.start, end=start+4*(2*n+4),
        w=(p,v)=>rom.writeUInt32LE(u(v),p);
    w(0,armB(0,start,14));rom[0xb2]=0x96;
    w(start,0xe3a00000|(s.base<<12)|s.imm);
    s.targets.forEach((to,i)=>{
        const at=start+4+8*i,literal=data+4*i,d=literal-at-8,value=u(to-end-8);
        assert(Math.abs(d)<0x1000);
        w(at,0xe51f0000|(s.sc<<12)|(d>=0?1<<23:0)|Math.abs(d));
        w(at+4,0xe5800000|(s.base<<16)|(s.sc<<12)|4*i);
        w(literal,value);w(to,0xe3a07040+i);w(to+4,0xeafffffe);
    });
    w(end-12,0xe3500000|(s.index<<16)|(n-1));
    w(end-8,armB(end-8,fallback,8));w(fallback,0xeafffffe);
    w(end-4,0xe7900100|(s.base<<16)|(s.out<<12)|s.index);
    w(end,0xe08ff000|s.out);
    return {rom};
}
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync,spawnSync}=require("node:child_process"),{translateARM,disasmARM}=require("../arm"),
    emit=require("../java_backend"),{plan}=require("../arm-relative-table-java-descriptor");
const root=path.resolve(__dirname,"../.."),runtime=path.join(root,"java/src/com/gba2apk/game"),
    test=path.join(root,"java/tests/verified-edge");
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"generated-arm-edge-"));
const files=d=>fs.readdirSync(d).filter(p=>p.endsWith(".java")).map(p=>path.join(d,p));
function run(args){
    try{return execFileSync(java,args,{encoding:"utf8",timeout:90000,stdio:"pipe"});}
    catch(e){throw Error((e.stdout||"")+(e.stderr||"")||e.message);}
}
// Build the same exact C front-end operation strings from ROM instructions
// in the closed test fixture, then use the real descriptor planner/backend.
// No synthetic Java Program or hand-written target bodies enter this test.
function stockFor(rom,p){
    const w=pc=>rom.readUInt32LE(pc-B),rows=(key,end)=>{
        const out=[];
        for(let pc=key;pc<=end;pc+=4){
            const op=w(pc),lit=p.entries.find((e,i)=>pc===p.begin+4+i*8);
            out.push(`  /* 0x${pc.toString(16)}: ${disasmARM(op,pc)} */`,
                `  R[15] = 0x${(pc+8).toString(16)}u;`,lit?
                `  R[${(op>>>12)&15}] = 0x${(lit.offset>>>0).toString(16)}u;`:
                "  "+translateARM(op,pc).replace(/goto gba_dispatch;/g,"return;"));
        }
        return out;
    };
    return [{key:p.begin,lines:rows(p.begin,p.site),ninstr:(p.site-p.begin)/4,succs:[{addr:p.fallback,thumb:false}]},
        {key:p.fallback,lines:rows(p.fallback,p.fallback),ninstr:1,succs:[{addr:p.fallback,thumb:false}]}];
}
function game(natural=false){
    let src=fs.readFileSync(path.join(runtime,"Game.java"),"utf8");
    const insert=(before,after)=>{assert.equal(src.split(before).length,2);src=src.replace(before,after);};
    insert("    private void runFrame(int budget,int[] raster){",`
    transient final VerifiedAotEdge testEdges=new VerifiedAotEdge(Program.ENTRY);
    private transient final int[] armHistory=new int[40];
    private transient int armUsed,carryPSR,carryCycle;
    private transient boolean armNatural;
    private transient int[] carryRegs,carryCells;
    void testInstruction(int pc){armHistory[armUsed++]=pc;}
    void testArmBody(int key){if(!testEdges.enterBody(key))unsupported("ARM edge permit body");}
    private boolean armPrivate(int key){
        for(int i=0;i<ArmRelativeTableRegistration.privilegedCount();i++)
            if(key==ArmRelativeTableRegistration.privilegedAt(i))return true;
        return false;
    }
    private boolean armQuiet() {
        if(!Program.NO_CARTRIDGE || waitKind!=0 || irqInFlight() || (CPSR&0x3f)!=0x1f ||
                timedRamDma!=null || checkpointProgram!=null || (io[0x208]&1)!=0)return false;
        for(int a=0xba;a<=0xde;a+=12)if((raw16(io,a)&0x8000)!=0)return false;
        return true;
    }
    private int[] armCells(){
        int[] a=new int[ArmRelativeTableRegistration.cellCount()];
        for(int i=0;i<a.length;i++)a[i]=rw(ArmRelativeTableRegistration.cellAt(i).address);
        return a;
    }
    private boolean armCarrySame(){
        return carryRegs==null || (CPSR==carryPSR && cycle==carryCycle &&
            Arrays.equals(carryRegs,R) && Arrays.equals(carryCells,armCells()));
    }
    private boolean armTransition(int from,int to) {
        for(int i=0;i<ArmRelativeTableRegistration.transitionCount();i++){
            ArmRelativeTableRegistration.Transition e=ArmRelativeTableRegistration.transitionAt(i);
            if(e.sourceKey!=from||e.nextKey!=to||e.instructionCount()!=armUsed)continue;
            boolean exact=true;
            for(int n=0;n<armUsed;n++)exact&=e.instructionAt(n)==armHistory[n];
            if(!exact)continue;
            if(e.kind==ArmRelativeTableRegistration.CASE){
                ArmRelativeTableRegistration.Cell c=ArmRelativeTableRegistration.cellAt(e.slot);
                if(R[ArmRelativeTableRegistration.INDEX_REGISTER]!=c.slot ||
                   R[ArmRelativeTableRegistration.RESULT_REGISTER]!=c.offset ||
                   rw(c.address)!=c.offset||e.instruction+8+c.offset!=to)continue;
            }
            if(e.kind==ArmRelativeTableRegistration.GUARD &&
               Integer.compareUnsigned(R[ArmRelativeTableRegistration.INDEX_REGISTER],
                   ArmRelativeTableRegistration.cellCount())<0)continue;
            return true;
        }
        return false;
    }
    private void runFrame(int budget,int[] raster){`);
    insert("        try{runFrame(budget,raster);}finally{",`
        testEdges.beginFrame(serial,R[15],armQuiet()&&armCarrySame());
        armNatural=false;
        try{runFrame(budget,raster);}finally{
            if(armNatural&&armQuiet()){
                testEdges.finishFrame(serial,R[15],true);
                carryRegs=R.clone();carryCells=armCells();carryPSR=CPSR;carryCycle=cycle;
            }else{testEdges.interrupt();carryRegs=null;}`);
    insert("            if (key==IRQ_RETURN) {",`
            armUsed=0;
            if(!testEdges.beforeDispatch(key,armPrivate(R[15]),armQuiet()&&R[15]==key&&armCarrySame()))
                unsupported("ARM edge permit");
            carryRegs=null;
            if (key==IRQ_RETURN) {`);
    insert("            if(spent==0)spent=flashReadThunk(key);",`
            testEdges.afterDispatch(key,R[15],spent>0&&armTransition(key,R[15]),armQuiet());
            if(spent==0)spent=flashReadThunk(key);`);
    const end="            blocks++; advance(spent,raster);\n            if(serial!=t){publishVisible(raster); return;}";
    // Deterministic test clock: advance one full frame after the real block.
    // This deliberately does not make a native cycle-parity claim.
    insert(end,end.replace("advance(spent,raster)", natural?"advance(spent,raster)":"advance(280896,raster)")
        .replace("publishVisible(raster); return;","publishVisible(raster); armNatural=true; return;"));
    return src;
}
try{
    for(const [i,layout] of layouts.entries()){
        const {rom}=fixture(layout),proof=inspect(rom),dir=path.join(tmp,String(i)),gen=path.join(dir,"gen");
        fs.mkdirSync(dir);
        const x=plan(rom,stockFor(rom,proof),128);
        assert.equal(x.status,"candidate-closed-arm-table",x.reason);
        const keys=new Set(x.additions.map(b=>b.key));
        emit(gen,rom,proof.begin,x.blocks.map(b=>({...b,lines:[
            ...(keys.has(b.key)?[`g.testArmBody(0x${b.key.toString(16)});`]:[]),
            ...b.lines.flatMap(line=>{
                const m=/^\s*\/\* (0x[0-9a-f]+):/.exec(line);
                return m?[line,`g.testInstruction(${m[1]});`]:[line];
            })
        ]})),true,false);
        fs.writeFileSync(path.join(gen,x.registration.file),x.registration.source);
        const derived=path.join(dir,"Game.java");fs.writeFileSync(derived,game());
        run(["-Xmx260m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",dir,
            ...files(runtime).filter(f=>path.basename(f)!=="Game.java"),...files(gen),derived,
            path.join(test,"VerifiedAotEdge.java"),path.join(test,"GeneratedArmEdgeProbe.java")]);
        run(["-Xmx96m","-cp",dir,"com.gba2apk.game.GeneratedArmEdgeProbe"]);
        const natural=path.join(dir,"natural");fs.mkdirSync(natural);
        fs.writeFileSync(derived,game(true));
        run(["-Xmx260m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",natural,
            ...files(runtime).filter(f=>path.basename(f)!=="Game.java"),...files(gen),derived,
            path.join(test,"VerifiedAotEdge.java"),path.join(root,"java/tests/Headless.java")]);
        const empty=path.join(dir,"empty"),snapshots=path.join(dir,"snapshots");
        fs.writeFileSync(empty,Buffer.alloc(0));
        function headless(n,env){
            const base=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith("GBA2APK_")));
            const z=spawnSync(java,["-Xmx96m","-cp",natural,"com.gba2apk.game.Headless",empty,"--raw",String(n)],
                {encoding:"utf8",timeout:90000,env:{...base,...env}});
            if(z.error)throw z.error;
            return z;
        }
        const live=headless(2,{GBA2APK_SNAPSHOT_DIR:snapshots,GBA2APK_SNAPSHOT_INTERVAL:"1"});
        assert.equal(live.status,0,live.stdout+live.stderr);
        const terminal=(proof.targets[0]+4).toString(16).padStart(8,"0");
        for(const frame of [1,2])
            assert.match(live.stdout,new RegExp("FRAME "+frame+" PC="+terminal+" CPSR=[0-9a-f]+ R7=64"));
        const saved=path.join(snapshots,"frame-1.state");
        const content=fs.readFileSync(saved);
        assert(content.length>1000&&!content.includes("testEdges")&&!content.includes("carryRegs"));
        const resumed=headless(2,{GBA2APK_RESUME:saved});
        assert.notEqual(resumed.status,0);
        assert.match(resumed.stderr,/ARM edge permit/);
        assert(!resumed.stdout.includes("FRAME 2"),resumed.stdout);

    }
    console.log("Generated ARM edges: 2 relocated detached JVM layouts; 5 targets across frames and 25 denied invalidations/direct entries; 2 exact Headless checkpoint resumes denied at natural frame boundaries");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
