"use strict";

// Attach the prototype to a disposable copy of the real Game dispatch loop.
// This tests ownership and frame boundaries; no production Game is modified.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_VERIFIED_EDGE_ROOT||path.resolve(__dirname,"../..");
const runtime=path.join(root,"java/src/com/gba2apk/game"),
    tests=path.join(root,"java/tests/verified-edge");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"aot-edge-frame-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const javaFiles=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const run=args=>{
    const r=spawnSync(java,args,{encoding:"utf8",timeout:90000});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
    return r.stdout.trim();
};
try {
    let src=fs.readFileSync(path.join(runtime,"Game.java"),"utf8");
    const insert=(before,after)=>{
        assert.equal(src.split(before).length,2,"unique dispatch seam: "+before);
        src=src.replace(before,after);
    };
    insert("    private void runFrame(int budget,int[] raster){",`
    final transient VerifiedAotEdge testEdges=new VerifiedAotEdge(Program.ENTRY);
    private transient boolean testNaturalBoundary;
    private transient int[] testCarryRegisters;
    private transient int testCarryPsr,testCarryCycle,testCarryCell;
    void revokeTestEdgeCheckpoint() {
        testEdges.interrupt();
        testCarryRegisters=null;
        testNaturalBoundary=false;
    }
    private boolean sameTestCarry() {
        return testCarryRegisters==null ||
            (CPSR==testCarryPsr && cycle==testCarryCycle && rw(0x02000000)==testCarryCell
                && Arrays.equals(R,testCarryRegisters));
    }
    private boolean quietTestEdge() {
        if(!Program.NO_CARTRIDGE || waitKind!=0 || irqInFlight() || (CPSR&0x3f)!=0x1f
                || timedRamDma!=null || checkpointProgram!=null || (io[0x208]&1)!=0) return false;
        for (int a=0xba;a<=0xde;a+=12) if((raw16(io,a)&0x8000)!=0) return false;
        return true;
    }
    private void runFrame(int budget,int[] raster){`);
    insert("        try{runFrame(budget,raster);}finally{",`
        testEdges.beginFrame(serial,R[15],quietTestEdge()&&sameTestCarry());
        testNaturalBoundary=false;
        try{runFrame(budget,raster);}finally{
            if(testNaturalBoundary&&quietTestEdge()){
                testEdges.finishFrame(serial,R[15],true);
                testCarryRegisters=R.clone();
                testCarryPsr=CPSR;testCarryCycle=cycle;testCarryCell=rw(0x02000000);
            }else{
                testEdges.interrupt();
                testCarryRegisters=null;
            }`);
    insert("            if (key==IRQ_RETURN) {",`
            if(!testEdges.beforeDispatch(key,Program.isNew(key),
                 quietTestEdge() && R[15]==key && sameTestCarry())) unsupported("entrada AOT sin transición");
            testCarryRegisters=null;
            if (key==IRQ_RETURN) {`);
    insert("            if(spent==0)spent=flashReadThunk(key);",`
            int successor=(R[15]&~1)|((CPSR&CPSR_T)!=0?1:0);
            testEdges.afterDispatch(key,successor,spent>0&&Program.edge(key,successor),quietTestEdge());
            if(spent==0)spent=flashReadThunk(key);`);
    const boundary="            blocks++; advance(spent,raster);\n            if(serial!=t){publishVisible(raster); return;}";
    insert(boundary,boundary.replace("publishVisible(raster); return;","publishVisible(raster); testNaturalBoundary=true; return;"));
    const game=path.join(tmp,"Game.java");
    fs.writeFileSync(game,src);
    // Run the actual checkpoint codec, with revocation at the validated
    // commit point alongside the existing non-serialized DMA receipt hook.
    const codec=path.join(tmp,"Headless.java"),
        raw=fs.readFileSync(path.join(root,"java/tests/Headless.java"),"utf8"),
        revocation="        g.revokeQueuedTileReceipts();";
    assert.equal(raw.split(revocation).length,2,"unique checkpoint authority seam");
    fs.writeFileSync(codec,raw.replace(revocation,revocation+"\n        g.revokeTestEdgeCheckpoint();"));
    run(["-Xmx260m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",tmp,...javaFiles(runtime).filter(f=>path.basename(f)!=="Game.java"),game,
        codec,path.join(tests,"VerifiedAotEdge.java"),path.join(tests,"VerifiedAotEdgeFrameProbe.java")]);
    console.log(run(["-Xmx96m","-cp",tmp,"com.gba2apk.game.VerifiedAotEdgeFrameProbe"]));
} finally {fs.rmSync(tmp,{recursive:true,force:true});}
