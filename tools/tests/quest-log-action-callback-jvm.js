"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync:run}=require("node:child_process"),{source,prepareGetter,prepareText}=require("../quest-log-action-callback"),a=require("node:assert/strict");
const java=process.env.JAVA||"java";
for(const rel of [0,0x280]){
    const q={kind:"quest-log-action-callback",id:35,tag:0x08002001+rel,at:0x08004100+rel,table:0x08004074+rel,
        links:[0x08003001+rel,0x08003101+rel],outer:0x08005001+rel,invoke:0x08005201+rel,
        cell:0x02036000+rel,callback:0x08005301+rel,clock:0x02036010+rel,counter:0x02036100+rel,
        event:0x02036200+rel,scene:0x02036300+rel,save:0x03005000+rel,stride:0x668,offset:0x1868};
    const R=0x08000000,rom=Buffer.alloc(0x6800),g=R+0x2250+2*rel,base=R+0x6100+rel,at=base+q.id,call=q.tag-1+6;
    const h=(p,v)=>rom.writeUInt16LE(v,p-R),w=(p,v)=>rom.writeUInt32LE(v,p-R);
    const delta=g-call-4;
    h(call,0xf000|((delta>>12)&2047));h(call+2,0xf800|((delta>>1)&2047));
    for(const [i,v] of [0x0400,0x0c00,0,0x8853,0,0x1880,0x7800,0x3804,0x4358,0x3004,0x1809,0x1c08,0x4770].entries())h(g+2*i,v);
    const lit=(p,slot,v)=>{h(p,0x4a00|((slot-((p+4)&~3))>>2));w(slot,v);};
    lit(g+4,g+32,q.event);lit(g+8,g+36,base);rom[at-R]=6;
    Object.assign(q,{step:R+0x4500+rel,tick:R+0x4600+rel});
    const width={kind:"quest-log-event-width",base,lower:35,sizes:[6],counter:q.counter,dispatch:{scene:q.scene,save:q.save}};
    const getter=prepareGetter(rom,{width,action:q});
    a(getter);a.equal(getter.site,g+12);
    a.equal(prepareGetter(rom,{width,action:q},(p,n)=>p===at&&n===1),null);
    rom[at-R]=8;a.equal(prepareGetter(rom,{width,action:q}),null);rom[at-R]=6;
    h(g+12,0x7801);a.equal(prepareGetter(rom,{width,action:q}),null);h(g+12,0x7800);
    w(g+32,q.event+4);a.equal(prepareGetter(rom,{width,action:q}),null);w(g+32,q.event);
    const fn=q.tag-1,cp=R+0x3000+rel,fmt=R+0x3400+rel,row=R+0x4480+2*rel,
        chars=R+0x5001+2*rel,dest=0x02006500+rel;
    const many=(x,ops)=>ops.forEach((v,i)=>h(x+2*i,v));
    const bl=(x,t)=>{const e=t-x-4;h(x,0xf000|((e>>12)&2047));h(x+2,0xf800|((e>>1)&2047));};
    const lit2=(p,r,slot,v)=>{h(p,0x4800|(r<<8)|((slot-((p+4)&~3))>>2));w(slot,v);};
    many(fn+10,[0x1c05,0x786e,0,0x7829,0,0,0,0,0x00b1,0x1889,0x6809]);
    bl(fn+18,fmt);lit2(fn+22,0,fn+60,dest);lit2(fn+24,2,fn+64,row);bl(fn+32,cp);
    many(fmt,[0xb500,0x0409,0x0c09,0x2200,0,0,0xbc02,0x4708]);bl(fmt+8,fmt+20);
    many(cp,[0xb500,0x1c03,0xe002,0x701a,0x3301,0x3101,0x780a,0x1c10,0x28ff,
        0xd1f8,0x20ff,0x7018,0x1c18,0xbc02,0x4708]);
    w(row,chars);
    const menuText={sites:new Map([[cp+12,"R[2]=NativeMenuText.read(g,R[1]);"]]),exports:new Map()};
    for(const [i,v] of [0xc1,0xce,0xff].entries()){
        rom[chars-R+i]=v;menuText.exports.set(chars+i,{kind:i===2?"end":"glyph",expr:v});
    }
    const text=prepareText(rom,{action:q,getter,menuText});a(text);a.equal(text.site,fn+30);
    a.equal(prepareText(rom,{action:q,getter,menuText},(p,n)=>p===row&&n===4),null);
    a.equal(prepareText(rom,{action:q,getter,menuText:{...menuText,sites:new Map()}}),null);
    rom[chars-R]=0xfc;a.equal(prepareText(rom,{action:q,getter,menuText}),null);rom[chars-R]=0xc1;
    rom[chars-R+2]=1;a.equal(prepareText(rom,{action:q,getter,menuText}),null);rom[chars-R+2]=0xff;
    menuText.exports.get(chars+1).expr=1;a.equal(prepareText(rom,{action:q,getter,menuText}),null);
    menuText.exports.get(chars+1).expr=0xce;
    const render={classAt:R+0x5600+rel,output:0x02005300+rel,descBase:R+0x5800+rel,descAt:R+0x580c+rel,
        template:R+0x5a01+rel,copyReturn:R+0x2000+rel+37,expandReturn:R+0x2000+rel+205,
        save2:0x03005100+rel,glyphs:[0xc1,0xce,0xc0]};
    const bd={src:R+0x7800+rel,heap:0x03006010+rel,holder:0x02006402+rel,arena:0x0200a000+rel,
        link:R+0x7101+rel,buildReturn:R+0x7121+rel,printReturn:R+0x7141+rel,
        advanceReturns:[R+0x7151+rel,R+0x7161+rel],tiles:Array.from({length:3},(_,i)=>Array.from({length:8},(_,j)=>100*i+j))};
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-recap-action-fixture."));
    try{
        fs.writeFileSync(path.join(dir,"Probe.java"),`
class Emitted { ${source(q,getter,text,render,bd)} }
class Game {
 int[] R=new int[16];int reads,writes;
 void ww(int at,int v){writes++;mem.put(at,v);}
 java.util.Map<Integer,Integer> mem=new java.util.HashMap<>();
 boolean copyStackWordAvailable(int o){return mem.containsKey(R[13]+o);}
 int copyStackWord(int o){return mem.get(R[13]+o);}
 int readProvedCartByte(int p,int v){if(!((p==${at}&&v==6)||(p==${render.classAt}&&v==3)||p>=${render.template}&&p<${render.template+6}))throw new AssertionError();reads++;return v;}
 int readProvedCartWord(int at,int val){if(!((at==${q.at}&&val==${q.tag})||(at==${row}&&val==${chars})||(at==${render.descAt}&&val==${render.template})||at>=${bd.src}&&at<${bd.src+96}))throw new AssertionError();reads++;return val;}
}
public class Probe {
 static void check(Game g,boolean tick,int expect){
    int before=g.reads;java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.mem);
    if(Emitted.target(g,tick)!=expect||g.reads-before!=(expect<0?0:1)||!g.mem.equals(old))
       throw new AssertionError("tick="+tick);
 }
 static void width(Game g,int want){
    int before=g.reads;java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.mem);
    if(Emitted.width(g)!=want||g.reads-before!=(want<0?0:1)||!g.mem.equals(old))throw new AssertionError("width");
 }
 static void text(Game g,int want){
    int before=g.reads;java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.mem);
    if(Emitted.textPointer(g)!=want||g.reads-before!=(want<0?0:1)||!g.mem.equals(old))throw new AssertionError("text");
 }
 static void render(Game g,int site,int want){
    int before=g.reads;java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.mem);
    int got=site>=3?Emitted.renderGlyph(g,site==4):Emitted.renderField(g,site);
    if(got!=want||g.reads-before!=(want<0?0:1)||!g.mem.equals(old))throw new AssertionError("render "+site+" got "+got);
 }

 static void backdrop(){
    for(int k=0;k<180;k++){
      Game g=new Game();int[] r=g.R;int sp=r[13]=0x03007800,base=0x02005000,target=0x02024000,id=2;
      int y=k/30,j=k%30,role=y==0?0:y==5?2:1;
      r[14]=${bd.link};r[2]=0x04000008;r[9]=${bd.src};r[10]=id;r[8]=base;r[4]=j;r[5]=30*y;
      r[6]=32*role;r[7]=y+1;r[0]=r[9]+r[6];r[1]=base+32*k;
      g.mem.put(sp+28,${bd.buildReturn});g.mem.put(sp+60,${bd.printReturn});
      g.mem.put(sp+68,k%2==0?${bd.advanceReturns[0]}:${bd.advanceReturns[1]});
      g.mem.put(sp+80,${q.outer});g.mem.put(sp+88,${q.invoke});g.mem.put(${q.cell},${q.callback});
      g.mem.put(${bd.heap},0x02000000);g.mem.put(base-16,1);g.mem.put(base-12,5760);
      g.mem.put(${bd.holder+2},id);g.mem.put(${bd.arena}+12*id,0x1e000000);
      g.mem.put(${bd.arena}+12*id+4,6);g.mem.put(${bd.arena}+12*id+8,target);
      if(!Emitted.backdrop(g)||g.writes!=8||g.reads!=8)throw new AssertionError("tile "+k);
      for(int i=0;i<8;i++)if(g.mem.get(r[1]+4*i)!=100*role+i)throw new AssertionError("pixel "+i);
      for(int reg:new int[]{0,1,2,4,5,6,7,8,9,10,14}){
         r[reg]^=4;if(Emitted.backdrop(g))throw new AssertionError("reg "+reg);r[reg]^=4;}
      for(int key:new int[]{sp+28,sp+60,sp+68,sp+80,sp+88,${q.cell},${bd.heap},base-16,base-12,
         ${bd.holder+2},${bd.arena}+12*id,${bd.arena}+12*id+4,${bd.arena}+12*id+8}){
         int old=g.mem.remove(key);if(Emitted.backdrop(g))throw new AssertionError("owner ");g.mem.put(key,old);}
      if(g.writes!=8||g.reads!=8)throw new AssertionError("rejection has side effect");
    }
 }
 public static void main(String[] x){
    backdrop();
    for(boolean tick:new boolean[]{false,true})for(int reps:new int[]{0,3,15})for(int high:new int[]{0,2}){
        Game g=new Game();int[] r=g.R;
        int sp=r[13]=0x03007800,save=0x02002000,scene=2,idx=17,p=save+${q.offset}+scene*${q.stride}+4+high;
        int tag=${q.tag},link=tick?${q.links[1]}:${q.links[0]};
        r[0]=${q.at};r[14]=link;r[1]=tick?${q.table}:${q.id};r[2]=tick?p:${q.table};r[4]=tick?${q.event}:p;
        g.mem.put(sp+4,link);g.mem.put(sp+16,${q.outer});g.mem.put(sp+24,${q.invoke});
        g.mem.put(${q.cell},${q.callback});g.mem.put(${q.clock},idx<<8);
        g.mem.put(${q.counter}+4*idx,p);g.mem.put(${q.scene},scene);g.mem.put(${q.save},save);
        g.mem.put(save+0x1300+scene*${q.stride},2);
        g.mem.put(p&~3,((reps<<12)|${q.id})<<(high*8));g.mem.put(${q.event},(1<<16)|(reps<<8)|${q.id});
        check(g,tick,tag);
        for(int key:new int[]{sp+4,sp+16,sp+24,${q.cell},${q.clock},${q.counter}+4*idx,${q.scene},${q.save},
            save+0x1300+scene*${q.stride},p&~3}){
            int old=g.mem.remove(key);check(g,tick,-1);g.mem.put(key,old);}
        if(tick){g.mem.put(${q.event},(16<<16)|(reps<<8)|${q.id});check(g,tick,-1);}
        for(int reg:new int[]{0,1,2,4,14}){r[reg]^=4;check(g,tick,-1);r[reg]^=4;}
        r[0]=${at};r[1]=p;r[2]=${base};r[3]=tick?1:0;r[4]=tick?${q.event}:p;r[14]=${getter.call};
        g.mem.put(sp,r[4]);g.mem.put(sp+16,tick?${getter.tickReturn}:${getter.startReturn});
        g.mem.put(sp+24,link);g.mem.put(sp+36,${q.outer});g.mem.put(sp+44,${q.invoke});
        g.mem.put(${q.event},(r[3]<<16)|(reps<<8)|${q.id});
        width(g,6);
        for(int key:new int[]{sp,sp+16,sp+24,sp+36,sp+44,${q.cell},${q.clock},${q.event},p&~3}){
           int old=g.mem.remove(key);width(g,-1);g.mem.put(key,old);
        }
        for(int reg:new int[]{0,1,2,3,4,14}){r[reg]^=4;width(g,-1);r[reg]^=4;}
        r[0]=${dest};r[1]=${row};r[2]=${row};r[5]=p+4+(tick?2:0);r[6]=0;
        int cell=r[5]+1;
        g.mem.put(cell&~3,0);
        text(g,tick&&reps==0?-1:${chars});
        g.mem.put(cell&~3,1<<((cell&3)*8));text(g,-1);g.mem.put(cell&~3,0);
        r[6]=1;text(g,-1);r[6]=0;
        g.mem.remove(cell&~3);text(g,-1);
        g.mem.put(cell&~3,0);
        int allowed=tick&&reps==0?-1:3;
        r[14]=${render.copyReturn};r[0]=${render.classAt};r[1]=r[0];
        render(g,0,allowed);r[6]=1;render(g,0,-1);r[6]=0;
        r[0]=${render.output};r[2]=${render.descBase};render(g,1,allowed);
        r[1]=${render.descAt};render(g,2,allowed<0?-1:${render.template});
        int oldR4=r[4],oldR5=r[5];
        r[13]-=12;
        g.mem.put(sp-12,oldR4);g.mem.put(sp-8,oldR5);g.mem.put(sp-4,${render.expandReturn});
        g.mem.put(${render.save2},0x02023000);g.mem.put(0x02023000,0x00ffcecd);
        for(int i=0;i<6;i++){
            r[5]=${render.template}+i;r[4]=${render.output}+(i>1?i:0);
            render(g,i==1?4:3,allowed<0?-1:new int[]{253,1,0xc1,0xce,0xc0,255}[i]);}
        r[4]++;render(g,3,-1);
        r[4]--;g.mem.put(0x02023000,0x00fffccd);render(g,3,-1);



    }
 }
}
`);
        run(java,["-Xmx128m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-d",dir,
            path.join(dir,"Probe.java")],{stdio:"inherit"});
        run(java,["-Xmx64m","-XX:ActiveProcessorCount=1","-cp",dir,"Probe"],{stdio:"inherit"});
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS relocated exact stock action start/tick, width and lexical pointer incompatibility, owner rejects, 360 complete scoped backdrop tile checks");
