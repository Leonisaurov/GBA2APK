"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {compiledAddresses,emitProgramField}=require("../queued-tile-checkpoint-metadata");
const a=0x0800041c,b=0x08000614,count=0x03000207;
const proof={plans:[{entries:[0x08001000]},{materialPages:[{count,rows:0x02003000,publish:a,drain:b}]}],
    publications:new Map([[a,["g.appendFake()"]]]),transfers:new Map([[b,["g.drainFake()"]]])};
const block=(at,fn,key=at|1)=>({key,lines:["  /* 0x"+at.toString(16)+": test */","  if(!(g."+fn+"Fake())){ stock(); }"]});
const pair=[block(a,"append"),block(b,"drain")];
t.deepEqual(compiledAddresses(proof,pair),[count]);
t.deepEqual(compiledAddresses(proof,[]),[]);
t.deepEqual(compiledAddresses(proof,[{...pair[0],aliasOf:a+4},block(b,"drain",b)]),[]);
t.throws(()=>compiledAddresses(proof,pair.slice(0,1)));
t.throws(()=>compiledAddresses(proof,[block(a,"wrong"),pair[1]]));
t.throws(()=>compiledAddresses(proof,[...pair,block(a,"wrong",(a+16)|1)]));
const program="final class Program{static final boolean NO_CARTRIDGE=true;\n}\n";
const emitted=emitProgramField(program,[count]);
t.match(emitted,/private static final int\[\] HEADLESS_QUEUE_COUNTS=\{50332167\};/);
t.throws(()=>emitProgramField(emitted,[count]));
t.throws(()=>emitProgramField(program.replace("true","false"),[]));
if(process.argv.includes("--jvm")){
    const root=path.join(__dirname,"../.."),d=fs.mkdtempSync(path.join(os.tmpdir(),"headless-quiet-checkpoints."));
    try{
        const headless=fs.readFileSync(path.join(root,"java/tests/Headless.java"),"utf8");
        const lines=headless.slice(headless.indexOf("    static final class QuietCapture"),
            headless.indexOf("    static void checkpoint(Game g,Path path,boolean write)"));
        const gate=fs.readFileSync(path.join(root,"java/src/com/gba2apk/game/CheckpointDmaGate.java"),"utf8")
            .replace(/^package .*;\n/m,"").replace(/^import java.util.BitSet;\n/m,"");
        fs.writeFileSync(path.join(d,"Probe.java"),`
import java.io.*;
import java.util.*;
import java.lang.reflect.Field;
class Probe {
 static void verify(java.util.Collection<Integer> frames,int n,int last,int[] status,int[] writes,String... wanted)throws Exception{
   var q=new Probe.QuietCapture(frames,n);
   var log=new ArrayList<String>();var got=new ArrayList<Integer>();
   Game g=new Game();var meta=new Probe.QuietGame();
   for(int f=1;f<=last;f++){
     g.iwram[0x207]=(byte)(status[f-1]==1?1:0);g.dmaRunning[0]=status[f-1]==2;
     if(q.needsStatus(f))q.accept(f,meta.inspect(g),got::add,log::add);
   }
   q.finish(last,log::add);
   if(!log.equals(Arrays.asList(wanted))||!got.equals(Arrays.stream(writes).boxed().toList()))throw new AssertionError(log+" "+got);
 }
 public static void main(String[] args)throws Exception{
    verify(List.of(2),4,3,new int[]{1,0,0},new int[]{2},"CHECKPOINT EXACT requested=2 actual=2");
    verify(List.of(2,3),2,4,new int[]{0,1,2,0},new int[]{4},
        "CHECKPOINT DEFERRED requested=2 actual=4","CHECKPOINT DEFERRED requested=3 actual=4");
    verify(List.of(2),1,5,new int[]{0,1,1,0,0},new int[]{},
        "CHECKPOINT EXPIRED requested=2 last=3 reason=PENDING_QUEUE");
    verify(List.of(2),10,3,new int[]{0,1,2},new int[]{},
        "CHECKPOINT EXPIRED requested=2 last=3 reason=RUN_ENDED");
    verify(List.of(2),0,2,new int[]{0,2},new int[]{},
        "CHECKPOINT EXPIRED requested=2 last=2 reason=ACTIVE_TRANSFER");
    var q=new Probe.QuietCapture(List.of(1),4);
    try{q.accept(1,CheckpointDmaGate.Status.INVALID_STATE,f->{throw new AssertionError();},line->{throw new AssertionError();});
        throw new AssertionError("invalid must not capture");}catch(IOException expected){}
    try{new Probe.QuietCapture(List.of(1),121);throw new AssertionError();}catch(IllegalArgumentException expected){}
    try{new Probe.QuietCapture(List.of(1,1),0);throw new AssertionError();}catch(IllegalArgumentException expected){}
    var g=new Game();g.typedDmaSrc=0x08008000;var meta=new Probe.QuietGame();
    if(meta.inspect(g)!=CheckpointDmaGate.Status.ACTIVE_TRANSFER)throw new AssertionError();
    g.typedDmaSrc=-1;g.iwram[0x207]=11;
    if(meta.inspect(g)!=CheckpointDmaGate.Status.PENDING_QUEUE||g.iwram[0x207]!=11)throw new AssertionError();
    g.iwram[0x207]=0;g.preparedIwram.set(0x207);
    if(meta.inspect(g)!=CheckpointDmaGate.Status.INVALID_STATE||!g.preparedIwram.get(0x207))throw new AssertionError();
 }
 ${lines}
}
class Game{
 final byte[] ewram=new byte[0x40000],iwram=new byte[0x8000];
 final boolean[] dmaRunning=new boolean[4];
 BitSet missingIwram=new BitSet(),preparedIwram=new BitSet();
 int pendingIwram=-1,typedDmaSrc=-1;boolean queuedTileAppending;
 Object activeRaster,timedRamDma,timedRamBus,timedRamControl,timedVideoArmCount,typedSkinPixels,
   queuedTileActive,queuedTilePixels,checkpointProgram,sioMultiplayer,sioSession;
}
${emitted}
${gate}`);
        require("node:child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("Headless quiet checkpoints: exact emitted metadata, partial/foreign rejection"+
    (process.argv.includes("--jvm")?", exact/deferred/coalesced/expired/invalid JVM controls":""));
