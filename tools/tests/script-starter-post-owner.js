"use strict";
const z=require("node:assert/strict"),{emitGate,emitAwardGate}=require("../script-starter-post-owner");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{execFileSync}=require("node:child_process");

for(const [delta,id,selector,slot,flag] of [[0,5,0,4,0x228],[0x900,32,14,12,0x237]]){
    const arena=0x02006000+delta,saveSlot=0x03001000+delta,save=0x02012000+delta,
        selected=0x02003001+delta,lastTalked=0x02003006+delta,headerRam=0x02003030+delta,events=0x08150000+delta,
        scheduler=0x02003050+delta,result=0x02003052+delta,mode=0x02003055+delta,root=0x08160000+delta,
        flagOffset=0xee0+(flag>>3),flagMask=1<<(flag&7),selOff=0x1040,spOff=0x1042,species=25+id,
        template=0x11c0,metaOff=0x3000,group=4,num=3,objectCount=6,tag=id|(num<<8)|(group<<16),
        meta=(0x33|(group<<8)|(num<<16)|(id<<24)),aSelected=arena+36*slot,rec=save+template+48;
    const q={kind:"starter-post-remove-custody",choice:{group,number:num,events,native:{arena,save:saveSlot,headerRam,
        selectedSlot:selected,lastTalked,templateOffset:template,overrideMetaOffset:metaOff,overrideMagic:0x33,objectCount}},
        row:{localId:id,root},flag,flagOffset,flagMask,selectorOffset:selOff,speciesOffset:spOff,selector,species,
        mode,result,scheduler};
    const count=save+0x100,storage=save+0x400,give={kind:"starter-give-native",prior:{custody:q},choice:q.choice,
        yes:{prompt:{result:{address:result}}},records:[{kind:"give-native-party-creature",operands:[0x4002,5]}],native:{count,storage}};
    const java=emitGate(q)("ok")+"\n"+emitAwardGate(q,give)("after");
    z.equal(emitAwardGate(q,{...give,prior:{custody:{...q}}}),null);
    z.equal(emitAwardGate(q,{...give,native:{count:storage,storage}}),null);
    const code=`import java.util.*;
public class Check {
  static class Game {
    int[] R = new int[16];
    Map<Integer,Integer> m=new HashMap<>();
    Game(){R[13]=0x03007000;}
    int copyStackWord(int d){return m.getOrDefault(R[13]+d,-1);}
    boolean copyStackWordAvailable(int d){return m.containsKey(R[13]+d);}
    int rb(int p){return m.getOrDefault(p,0);}
    int rh(int p){return m.getOrDefault(p,0);}
    void put(int a,int v){m.put(a,v);}
  }
  ${java}
  static Game fresh() {
    Game g=new Game();
    g.put(${saveSlot},${save});g.put(${headerRam+4},${events});
    g.put(${selected&~3},${slot<<((selected&3)*8)});g.put(${lastTalked&~3},${id<<((lastTalked&3)*8)});
    g.put(${save+4},${group|(num<<8)});
    g.put(${save+metaOff},0);
    for(int i=0;i<16;i++){g.put(${arena}+i*36,0);g.put(${arena+8}+i*36,0);}
    g.put(${aSelected+8},${tag}); // native inactive record may keep its old tag
    g.put(${arena+36},1);g.put(${arena+44},${tag+1}); // unrelated active actor
    for(int i=0;i<${objectCount};i++)g.put(${save+template}+24*i,0);
    g.put(${rec},${id});g.put(${rec+16},${root});g.put(${rec+20},${flag});
    g.put(${save+flagOffset},${flagMask});g.put(${save+selOff},${selector});g.put(${save+spOff},${species});
    g.put(${result},1);return g;
  }
  public static void main(String[] args){
    if(!ok(fresh()))throw new RuntimeException("live successor state rejected");
    Game awarded=fresh();awarded.put(${count},1);awarded.put(${storage+84},5);
    if(after(awarded))throw new RuntimeException("Yes result is not party award success");
    awarded.put(${result},0);
    if(!after(awarded)||ok(awarded))throw new RuntimeException("party reward result 0 rejected");
    awarded.put(${count},0);if(after(awarded))throw new RuntimeException("empty party accepted");
    awarded.put(${count},1);awarded.put(${storage+84},4);
    if(after(awarded))throw new RuntimeException("stale party level accepted");
    awarded.put(${storage+84},5);awarded.put(${result},2);
    if(after(awarded))throw new RuntimeException("award fallback accepted");
    int[][] cases={{${save+flagOffset},0},{${result},0},{${result},255},{${scheduler},2},{${mode},1},
      {${save+selOff},${selector+1}},{${save+spOff},0},{${lastTalked&~3},0},
      {${save+4},${num|(group<<8)}},{${headerRam+4},0},{${aSelected},1},
      {${arena+44},${tag}},{${rec+16},0},{${rec+20},${flag+1}},{${save+metaOff},${meta}},
      {${save+template},${id}},{${selected&~3},${17<<((selected&3)*8)}}};
    for(int[] c:cases){Game g=fresh();g.put(c[0],c[1]);if(ok(g))throw new RuntimeException("mismatch accepted "+c[0]);}
    for(int c:new int[]{${aSelected},${arena+44},${rec},${rec+20},${saveSlot},${save+metaOff}}){
      Game g=fresh();g.m.remove(c);if(ok(g))throw new RuntimeException("unavailable accepted "+c);
    }
  }
}`;
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"post-remove-owner-test-"));
    try{
        fs.writeFileSync(path.join(tmp,"Check.java"),code);
        execFileSync("javac",["Check.java"],{cwd:tmp});
        execFileSync("java",["Check"],{cwd:tmp});
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
z.equal(emitGate({kind:"unrelated"}),null);
console.log("PASS two relocated Java custody gates, 46 false-state and 10 separate party-award checks");
