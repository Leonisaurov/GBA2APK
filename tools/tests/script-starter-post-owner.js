"use strict";
const z=require("node:assert/strict"),{emitGate,emitAwardGate,emitNicknameGate,emitRivalApproachGate,emitRivalIntroGate,emitRivalIntroPeekGate}=require("../script-starter-post-owner");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{execFileSync}=require("node:child_process");

for(const [delta,id,selector,slot,flag] of [[0,5,0,4,0x228],[0x900,32,14,12,0x237]]){
    const arena=0x02006000+delta,saveSlot=0x03001000+delta,save=0x02012000+delta,
        selected=0x02003001+delta,lastTalked=0x02003006+delta,headerRam=0x02003030+delta,events=0x08150000+delta,
        scheduler=0x02003050+delta,result=0x02003052+delta,mode=0x02003055+delta,root=0x08160000+delta,
        flagOffset=0xee0+(flag>>3),flagMask=1<<(flag&7),selOff=0x1040,spOff=0x1042,species=25+id,
        template=0x11c0,metaOff=0x3000,group=4,num=3,objectCount=6,tag=id|(num<<8)|(group<<16),
        meta=(0x33|(group<<8)|(num<<16)|(id<<24)),aSelected=arena+36*slot,rec=save+template+48;
    const q={kind:"starter-post-remove-custody",choice:{group,number:num,events,native:{arena,save:saveSlot,headerRam,
        selectedSlot:selected,lastTalked,templateOffset:template,overrideMetaOffset:metaOff,overrideMagic:0x33,objectCount,actorStride:36}},
        row:{localId:id,root,records:[null,null,{operands:[0x4011,selector]}]},flag,flagOffset,flagMask,selectorOffset:selOff,speciesOffset:spOff,selector,species,
        mode,result,scheduler};
    const count=save+0x100,storage=save+0x400,give={kind:"starter-give-native",prior:{custody:q},choice:q.choice,
        yes:{prompt:{result:{address:result}}},records:[{kind:"give-native-party-creature",operands:[0x4002,5]}],native:{count,storage}};
    const binding={base:0x08190000+delta,end:0x08190200+delta,runner:0x08130000+delta},
        resultRow={address:result,width:2,schedulerState:scheduler,task:0x08140001+delta},
        ctx=0x03007600+delta/2,child=0x081a4000+delta,parent=0x08165000+delta,
        menu={...binding,offset:parent,frontier:parent+8,child,result:resultRow},
        outcome={...binding,prompt:menu,offset:parent+8,frontier:parent+31},no=parent+47;
    Object.assign(give,binding);give.yes.prompt.result={...resultRow};
    const nick={...binding,kind:"starter-nickname-no",reward:{give,records:[{operands:[0x4031,0x4011]}]},offset:parent,frontier:no+1,menu,outcome,no:{target:no},close:{offset:no}};
    const phase=["open","branch","close"].map(k=>emitNicknameGate(q,give,nick,ctx,k)(k));
    z.equal(emitNicknameGate(q,give,nick,ctx+1,"open"),null);
    z.equal(emitNicknameGate(q,give,nick,ctx,"reward"),null);
    z.equal(emitNicknameGate(q,give,{...nick,menu:{...menu,result:{...resultRow,task:resultRow.task+2}}},ctx,"open"),null);
    const rival=8,tagRival=rival|(num<<8)|(group<<16),join=parent+0x200;
    const paths=[selector,selector+1,selector+2].map((v,i)=>{
        const start=parent+0x80+16*i,wait=start+7,jump=start+10;
        return {selector:v,selection:i===0?q.row:{},start,wait,jump,
            stream:{object:{id:rival,arena,mapGroup:group,mapNumber:num}},records:[
                {offset:start,kind:"apply-lifecycle-followup",operands:[rival,0x08020000]},
                {offset:wait,kind:"wait-lifecycle-followup",operands:[0]},
                {offset:jump,kind:"goto-rival-dialogue",operands:[join]}]};
    });
    const approach={...binding,kind:"starter-rival-approach",reward:nick.reward,nickname:nick,offset:nick.frontier,
        frontier:join,selector:0x4011,id:rival,branches:paths,records:paths.flatMap((x,i)=>[
            {offset:nick.frontier+11*i,kind:"compare-rival-approach-selector",operands:[0x4011,x.selector]},
            {offset:nick.frontier+11*i+5,kind:"goto-rival-approach-if-equal",operands:[1,x.start]}])};
    const context={...binding,ctx,mode:scheduler};
    const head=emitRivalApproachGate(q,give,approach,context,"head"),walk=emitRivalApproachGate(q,give,approach,context,"branch");
    z.ok(head&&walk);
    for(const altered of [
        {...approach,nickname:{...nick,frontier:nick.frontier+1}},
        {...approach,selector:0x4012},
        {...approach,id:q.row.localId},
        {...approach,branches:[{...paths[0],selection:{}},...paths.slice(1)]},
        {...approach,branches:[{...paths[0],stream:{object:{...paths[0].stream.object,mapGroup:group+1}}},...paths.slice(1)]}
    ])z.equal(emitRivalApproachGate(q,give,altered,context,"branch"),null);
    z.equal(emitRivalApproachGate(q,give,approach,{...context,mode:mode},"head"),null);
    z.equal(emitRivalApproachGate(q,give,approach,{...context,runner:binding.runner+2},"head"),null);
    const source=0x0818d000+delta, childR=child+0x100, resume=join+10;
    const record=(offset,kind,params,operands)=>({offset,kind,params,operands});
    const intro={...binding,parent:join+2,continuation:resume,source,child:childR,childCursor:childR+5,
        buttonReturnCursor:childR+7,records:[record(join+2,"literal-word",[1,4],[0,source]),record(join+8,"standard",[1],[4]),
            record(childR,"message",[4],[0]),record(childR+5,"message-wait",[],[]),record(childR+6,"button-wait",[],[]),
            record(childR+7,"return",[],[])]};
    const dialogue={...binding,kind:"starter-rival-dialogue",approach,reward:nick.reward,offset:join,intro,
        introText:{source,placeholders:[6]},records:[record(join,"save-replace-lifecycle-state",[1],[0]),...intro.records.slice(0,2),
            {offset:resume},{},{},{},{}]};
    const y={tag:0x081de101+delta,width:164,contextSlot:ctx+0x200};
    intro.records[4].nativeYield=y;intro.records[5].opcode=3;
    dialogue.remove=dialogue.records[3];Object.assign(dialogue.remove,{kind:"remove-rival-starter-object",opcode:83});
    const edge={contextSlot:y.contextSlot,child:childR+7,childOpcode:3,parent:resume,parentOpcode:83,
        site:y.tag+200,parentSite:y.tag+220,returnLink:y.tag+30};
    const peek=emitRivalIntroPeekGate(q,give,dialogue,context,edge);
    z.ok(peek);
    for(const alter of [{child:edge.child+1},{parent:edge.parent+1},{parentOpcode:84},
        {parentSite:edge.parentSite+2},{returnLink:edge.returnLink+2},{contextSlot:edge.contextSlot+4}])
        z.equal(emitRivalIntroPeekGate(q,give,dialogue,context,{...edge,...alter}),null);
    const talk=emitRivalIntroGate(q,give,dialogue,context);
    z.ok(talk);
    for(const altered of [
        {...dialogue,offset:join+1},
        {...dialogue,intro:{...intro,continuation:resume+1}},
        {...dialogue,intro:{...intro,childCursor:intro.childCursor+1}},
        {...dialogue,introText:{source,placeholders:[6,2]}},
        {...dialogue,records:[dialogue.records[0],{...dialogue.records[1]},...dialogue.records.slice(2)]}
    ])z.equal(emitRivalIntroGate(q,give,altered,context),null);
    z.equal(emitRivalIntroGate(q,give,dialogue,{...context,mode}),null);
    const java=[emitGate(q)("ok"),emitAwardGate(q,give)("after"),...phase,head("head"),walk("walk"),talk("talk"),peek("peek")].join("\n");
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
    Game naming=fresh(); naming.put(${count},1);naming.put(${storage+84},5);naming.put(${result},0);
    naming.put(${ctx},256);naming.put(${ctx+8},${parent});naming.put(${ctx+92},${binding.base});naming.put(${ctx+96},${binding.end});
    if(!open(naming)||branch(naming)||close(naming))throw new AssertionError("entry");
    naming.put(${ctx},257);naming.put(${ctx+8},${child+5});naming.put(${ctx+12},${parent+8});
    if(!open(naming))throw new AssertionError("child");
    naming.put(${ctx+12},${parent+9});if(open(naming))throw new AssertionError("foreign parent");naming.put(${ctx+12},${parent+8});
    naming.put(${result},255);if(open(naming)||branch(naming)||close(naming)||after(naming))throw new AssertionError("pending");
    naming.put(${result},1);naming.put(${ctx+8},${child+9});
    if(!branch(naming)||open(naming)||close(naming)||after(naming))throw new AssertionError("native yes return");
    naming.put(${ctx},256);naming.put(${ctx+8},${parent+11});
    if(!branch(naming)||close(naming))throw new AssertionError("native comparison");
    naming.put(${ctx+8},${no});if(close(naming))throw new AssertionError("yes in no close");
    naming.put(${result},0);if(!close(naming))throw new AssertionError("native no close");
    naming.put(${scheduler},1);if(close(naming))throw new AssertionError("waiting");
    Game rival=fresh();rival.put(${count},1);rival.put(${storage+84},5);rival.put(${result},0);
    rival.put(${ctx},256);rival.put(${ctx+8},${nick.frontier});rival.put(${ctx+92},${binding.base});rival.put(${ctx+96},${binding.end});
    if(head(rival))throw new AssertionError("no active rival");
    rival.put(${arena+44},${tagRival});
    if(!head(rival)||walk(rival))throw new AssertionError("rival head");
    rival.put(${ctx+8},${paths[0].wait});
    if(!walk(rival)||head(rival))throw new AssertionError("selected native branch");
    rival.put(${ctx+8},${paths[1].start});if(walk(rival))throw new AssertionError("other selector branch");
    rival.put(${ctx+8},${join});if(walk(rival)||head(rival))throw new AssertionError("dialogue frontier");
    rival.put(${ctx+8},${paths[0].jump});rival.put(${result},1);
    if(walk(rival))throw new AssertionError("nickname Yes");
    rival.put(${result},0);rival.put(${ctx},257);if(walk(rival))throw new AssertionError("foreign depth");rival.put(${ctx},256);
    rival.put(${save+selOff},${selector+1});if(walk(rival))throw new AssertionError("changed live selector");rival.put(${save+selOff},${selector});
    rival.put(${arena+72},1);rival.put(${arena+80},${tagRival});if(walk(rival))throw new AssertionError("duplicate active rival");
    rival.put(${arena+72},0);rival.put(${ctx+96},${binding.end+4});if(walk(rival))throw new AssertionError("wrong VM");
    rival.put(${ctx+96},${binding.end});rival.put(${ctx+8},${join});if(!talk(rival))throw new AssertionError("intro root");
    rival.put(${ctx+8},${join+9});if(!talk(rival))throw new AssertionError("standard argument");
    rival.put(${ctx+8},${resume});if(talk(rival))throw new AssertionError("object removal is not intro");
    rival.put(${ctx+8},${paths[0].jump});if(talk(rival))throw new AssertionError("approach is not intro");
    rival.put(${ctx},257);rival.put(${ctx+8},${childR+5});
    rival.put(${ctx+12},${resume});rival.put(${ctx+100},${source});
    if(!talk(rival))throw new AssertionError("native intro child");
    rival.put(${ctx+12},${resume+1});if(talk(rival))throw new AssertionError("wrong parent");
    rival.put(${ctx+12},${resume});rival.put(${ctx+100},${source+1});
    if(talk(rival))throw new AssertionError("wrong source");
    rival.put(${ctx+100},${source});rival.put(${ctx},258);
    if(talk(rival))throw new AssertionError("foreign depth");
    rival.put(${ctx},257);rival.put(${ctx+8},${childR+9});
    if(talk(rival))throw new AssertionError("past original return");
    rival.put(${ctx+8},${childR+7});rival.put(${arena+36},0);
    if(talk(rival))throw new AssertionError("rival no longer active");
    rival.put(${arena+36},1);
    rival.put(${ctx},0x010201);rival.put(${ctx+4},${y.tag});rival.put(${ctx+8},${childR+7});
    rival.put(${ctx+12},${resume});rival.put(${ctx+100},${source});
    rival.put(${y.contextSlot},${ctx});rival.put(rival.R[13],${edge.returnLink});rival.put(rival.R[13]+4,${ctx});
    rival.R[0]=${resume};rival.R[2]=${ctx};rival.R[4]=${y.contextSlot};rival.R[14]=${edge.returnLink};
    if(!peek(rival)||talk(rival))throw new AssertionError("native peek must not grant ordinary dispatch");
    int[][] peekAddress={{${ctx},257},{${ctx},514},{${ctx+4},0},{${ctx+8},${childR+6}},
       {${ctx+12},${resume+1}},{${ctx+100},${source+1}},{${y.contextSlot},${ctx+4}},
       {rival.R[13],0},{rival.R[13]+4,0},{${result},1}};
    for(int[] c:peekAddress){int old=rival.m.get(c[0]);rival.put(c[0],c[1]);if(peek(rival))throw new AssertionError("peek wrong state "+c[0]);rival.put(c[0],old);}
    for(int r:new int[]{0,1,2,4,14}){int old=rival.R[r];rival.R[r]=old+1;if(peek(rival))throw new AssertionError("peek wrong register "+r);rival.R[r]=old;}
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
console.log("PASS two relocated Java custody gates, 46 false-state and 10 separate party-award checks and 20 nickname runtime phase/owner checks");

console.log("PASS rival approach gate: 14 negative receipt controls and 20 JVM head/branch actor and VM checks");

console.log("PASS rival intro gate: 12 negative receipt and 20 JVM root/child controls");

console.log("PASS rival intro native parent-only peek: 12 static denials, 32 isolated JVM controls");
