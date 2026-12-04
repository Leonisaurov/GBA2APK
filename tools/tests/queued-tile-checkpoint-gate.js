"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {countAddresses}=require("../queued-tile-checkpoint-metadata");
const I=0x03000000,E=0x02000000,P=0x0800041c,D=0x08000614;
const page=(count,rows,publish=P,drain=D)=>({count,rows,publish,drain,source:0x0800a000,data:"synthetic, not metadata"});
const proof=pages=>({plans:[{entries:[1,2,3]},...pages.map(materialPages=>({materialPages}))],
    publications:new Map([[P,[true]]]),transfers:new Map([[D,[true]]])});
const a=page(I+0x18,E+0x100),b=page(E+0x2e8,I+0x680);
assert.deepEqual(countAddresses(),[]);
assert.deepEqual(countAddresses(proof([])),[]);
assert.deepEqual(countAddresses(proof([[a,a],[b]])),[b.count,a.count]);
assert.deepEqual(countAddresses(proof([[b],[a]])),[b.count,a.count]);
for(const bad of [
    [[page(a.count,E+0x400)],[a]],[[page(I+0x19,E+0x100)],[a]],[[page(I+0x19,E+0x104)],[a]],
    [[page(I+0x19,I+0x18)],[a]],[[page(E+0x101,I+0x680)],[a]],[[page(a.count,E+0x101)]],
    [[page(E+0x40000,E+0x100)]],[[page(I+0x8000,I+0x680)]],[[page(a.count,E+0x40000-236)]],
    [[page(a.count,a.rows,P+2)]],[[page(a.count,a.rows,P,D+2)]],[[]],
])assert.throws(()=>countAddresses(proof(bad)));
const source=path.join(__dirname,"../../java/src/com/gba2apk/game/CheckpointDmaGate.java");
if(process.argv.includes("--jvm")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"queued-dma-idle-test."));
    try{
        const code=fs.readFileSync(source,"utf8").replace(/^package[^\n]*\n/,"").replace(/^import java.util.BitSet;$/m,"");
        fs.writeFileSync(path.join(d,"Probe.java"),`
import java.util.BitSet;
import java.util.Arrays;
class Probe {
 static final int E=0x02000000,I=0x03000000,A=0x2e8,B=0x18;
 static void verify(String state,int[] counts,byte[] e,byte[] i,BitSet miss,BitSet exec,boolean[] running,boolean active) {
  byte[] beforeE=e==null?null:e.clone(),beforeI=i==null?null:i.clone();
  String actual=CheckpointDmaGate.inspect(counts,e,i,miss,exec,running,active).name();
  if(!actual.equals(state)||!Arrays.equals(e,beforeE)||!Arrays.equals(i,beforeI))throw new AssertionError(actual+" != "+state);
 }
 public static void main(String[] args) {
  int[] counts={E+A,I+B};byte[] e=new byte[0x40000],i=new byte[0x8000];boolean[] running=new boolean[4];
  BitSet miss=new BitSet(),exec=new BitSet();
  verify("QUIET",counts,e,i,miss,exec,running,false);
  verify("QUIET",new int[0],e,i,miss,exec,running,false);
  for(int n=1;n<=20;n++){
   i[B]=(byte)n;verify("PENDING_QUEUE",counts,e,i,miss,exec,running,false);i[B]=0;
   e[A]=(byte)n;verify("PENDING_QUEUE",counts,e,i,miss,exec,running,false);e[A]=0;
  }
  e[A]=(byte)255;verify("INVALID_STATE",counts,e,i,miss,exec,running,false);e[A]=0;
  i[B]=21;verify("INVALID_STATE",counts,e,i,miss,exec,running,false);i[B]=0;
  verify("ACTIVE_TRANSFER",counts,e,i,miss,exec,running,true);
  for(int n=0;n<4;n++){running[n]=true;verify("ACTIVE_TRANSFER",counts,e,i,miss,exec,running,false);running[n]=false;}
  miss.set(A+0x8000);verify("INVALID_STATE",counts,e,i,miss,exec,running,false);miss.clear();
  miss.set(B);verify("INVALID_STATE",counts,e,i,miss,exec,running,false);miss.clear();
  exec.set(B);verify("INVALID_STATE",counts,e,i,miss,exec,running,false);exec.clear();
  verify("INVALID_STATE",new int[]{I+B,E+A},e,i,miss,exec,running,false);
  verify("INVALID_STATE",new int[]{I+B,I+B},e,i,miss,exec,running,false);
  verify("INVALID_STATE",new int[]{0x040000d4},e,i,miss,exec,running,false);
  verify("INVALID_STATE",new int[]{I+0x8000},e,i,miss,exec,running,false);
  verify("INVALID_STATE",counts,new byte[1],i,miss,exec,running,false);
  verify("INVALID_STATE",counts,e,i,miss,exec,new boolean[5],false);
  // Restore candidate arrays are validated before touching live state.
  // This candidate queue cannot be ‘repaired’ by granting a guest receipt.
  byte[] candidateI=i.clone();candidateI[B]=1;
  verify("PENDING_QUEUE",counts,e,candidateI,miss,exec,running,false);
  verify("QUIET",counts,e,i,miss,exec,running,false);
 }
}
`+code);
        require("node:child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("DMA checkpoint gate: typed geometry, 12 metadata negatives"+
    (process.argv.includes("--jvm")?", 60 JVM checks and no live mutation":""));
