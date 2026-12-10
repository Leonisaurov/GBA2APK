"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    run=require("node:child_process").execFileSync,{prepare,source}=require("../quest-log-text-style"),R=0x08000000;
const java=process.env.JAVA||"java";
for(const d of [0,0x280]){
    const r=Buffer.alloc(0x3000),p=R+0x200+d,add=R+0x500+d,target=R+0x800+2*d,src=R+0x1800+d;
    const holder=0x02003002+d,arena=0x02004000+d,s=p+0x62;
    const w=(x,v)=>r.writeUInt32LE(v>>>0,x-R),h=(x,v)=>r.writeUInt16LE(v,x-R);
    const many=(x,v)=>v.forEach((y,i)=>h(x+2*i,y));
    const literal=(x,n,cell,val)=>{const delta=cell-((x+4)&~3);a(delta>=0&&delta<=1020&&!(delta&3));
        h(x,0x4800|(n<<8)|(delta>>2));w(cell,val);};
    const bl=(x,t)=>{const e=t-x-4;h(x,0xf000|((e>>12)&2047));h(x+2,0xf800|((e>>1)&2047));};
    many(s,[0x7830,0x2101,0x9100,0x2102,0x9101,0,0x9102,0x2100,0x9103,0x9504,
        0x2102,0x2202,0x2302,0,0,0x7830,0,0,0x7870]);
    literal(p+22,6,p+0xb0,holder);
    literal(add+16,1,add+0xc0,arena);
    literal(s+10,1,p+0xb4,src);bl(s+26,target);bl(s+32,add+0xd8);
    many(target,[0xb570,0x464e,0x4645,0xb460,0xb084,0x1c0d,0x990a,0x4688,0x990b,0x4689,0x9e0c,
        0x990d,0x9c0e,0x9400,0x466c,0x7120,0x4668,0x7145,0x7182,0x71c3,0x466a,0x7980,0x7210,
        0x4668,0x79c0,0x7250,0x4668,0x4642,0x7282,0x464a,0x72c2,0x7b23,0x2210,0x4252,
        0x1c10,0x4018,0x7320,0x466b,0x7870,0x0100,0x250f,0x7318,0x7833,0x1c28,0x4018,0x7b63,
        0x401a,0x4302,0x7362,0x466b,0x78b0,0x0100,0x402a,0x4302,0x735a,0x0609,0x0e09,0x4668,
        0x2200,0,0,0xb004,0xbc18,0x4698,0x46a1,0xbc70,0xbc01,0x4700]);
    bl(target+0x76,target+0xc0);
    const style=[1,2,9];style.forEach((v,i)=>r[src-R+i]=v);
    const windows={kind:"quest-log-window-rows",setup:p,adder:add,first:src-24,callbackCell:0x03005000+d,
        callback:R+0x2101+d,sites:Array(9).fill({}),stack:[36,40,44,48,52,56,64,72].map((o,i)=>[o,R+0x2201+4*i+d]),
        rows:[{lo:0x05030201,hi:0x00100203},{lo:0x06030102,hi:0x00200203},{lo:0x07020103,hi:0x00300403}]};
    const q=prepare(r,{windows});
    a(q);a.deepEqual(q.values,style);a.deepEqual(q.sites.map(x=>x.site),[target+0x4c,target+0x54,target+0x64]);
    a.equal(prepare(r,{windows,colors:new Map([[src,style]])}),null);
    a.equal(prepare(r,{windows},(a,n)=>a===src&&n===3),null);
    a.equal(prepare(r,{windows:{...windows,first:src-1}}),null);
    for(const site of [s+24,s+26,target+12,target+0x4c,target+0x54,target+0x64]){
        const old=r.readUInt16LE(site-R);h(site,0);a.equal(prepare(r,{windows}),null);h(site,old);
    }
    r[src-R+1]=16;a.equal(prepare(r,{windows}),null);r[src-R+1]=2;
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-recap-style-test."));
    try{
        fs.writeFileSync(path.join(dir,"Probe.java"),`
class Emitted { ${source(q)} }
class Game {
 int[] R=new int[16];int uses;
 java.util.Map<Integer,Integer> mem=new java.util.HashMap<>();
 boolean copyStackWordAvailable(int o){return mem.containsKey(R[13]+o);}
 int copyStackWord(int o){return mem.get(R[13]+o);}
 int readProvedCartByte(int a,int v){if(a<${src}||a>${src+2})throw new AssertionError();uses++;return v;}
}
public class Probe {
 static void check(Game g,int lane,int expect){
   int before=g.uses;java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.mem);
   if(Emitted.read(g,lane)!=expect||g.uses-before!=(expect<0?0:1)||!g.mem.equals(old))throw new AssertionError("lane "+lane);
 }
 public static void main(String[] args){
   for(int sp:new int[]{0x02001000,0x03007000}){
      Game g=new Game(); g.R[13]=sp;g.R[6]=${q.src};g.R[14]=${q.link};
      g.mem.put(sp+4,0x30201);g.mem.put(sp+32,${q.holder});g.mem.put(sp+36,${q.link});
      g.mem.put(sp+40,1);g.mem.put(sp+44,2);g.mem.put(sp+48,${src});g.mem.put(sp+52,0);
      g.mem.put(${q.callbackCell},${q.callback});
      g.mem.put(${holder-2},0x02010000);g.mem.put(${holder+2},3);
      ${q.stack.map(([o,v])=>`g.mem.put(sp+${o},${v});`).join("")}
      ${q.rows.map(([lo,hi],j)=>`g.mem.put(${arena+(1+j)*12},${lo});g.mem.put(${arena+(1+j)*12+4},${hi});`).join("")}
      for(int lane=0;lane<3;lane++)check(g,lane,new int[]{1,2,9}[lane]);
      check(g,3,-1);
      for(int key:new int[]{sp+4,sp+32,sp+36,sp+40,sp+44,sp+48,sp+52,sp+76,sp+112,
          ${holder-2},${holder+2},${q.callbackCell},${arena+12},${arena+24},${arena+36}}){
          int old=g.mem.remove(key);check(g,1,-1);g.mem.put(key,old);
      }
      g.R[14]^=2;check(g,1,-1);g.R[14]^=2;
      g.R[6]++;check(g,1,-1);
   }
 }
}
`);
        run(java,["-Xmx128m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-d",dir,
            path.join(dir,"Probe.java")],{stdio:"inherit"});
        run(java,["-Xmx64m","-XX:ActiveProcessorCount=1","-cp",dir,"Probe"],{stdio:"inherit"});
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS two relocated stock style matchers/JVM guards, exact three lanes, generic precedence and failed ownership");

// Same active palette bytes, but an independently owned, rendered later
// message. Exercise both the native selector and its nested printer frame.
for(const shift of [0,0x280]){
    const initial={kind:"quest-log-text-style",src:0x08011800+shift,holder:0x02022002+shift,arena:0x02024000+shift,
        callbackCell:0x03005000+shift,callback:0x08011101+shift,link:0x08011201+shift,
        rows:[[0x05030201,0x00100203],[0x06030102,0x00200203],[0x07020103,0x00300403]],
        values:[1,2,9],stack:[[76,0x08011301+shift]]};
    const later={index:0x08013000+shift,value:17,link:0x08014001+shift,
        output:0x02026000+shift,save2:0x03004100+shift,glyphs:[0xc0,0xbb],
        printReturn:0x08014201+shift,advanceReturns:[0x08014301+shift,0x08014401+shift],
        outer:0x08014501+shift,invoke:0x08014601+shift,cell:0x02027000+shift,callback:0x08014701+shift};
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"quest-window-later-test-"));
    try{
        fs.writeFileSync(path.join(tmp,"Probe.java"),`
class Emitted { ${source(initial,later)} }
class Game {
 int[] R=new int[16];int reads;
 java.util.Map<Integer,Integer> mem=new java.util.HashMap<>();
 boolean copyStackWordAvailable(int o){return mem.containsKey(R[13]+o);}
 int copyStackWord(int o){return mem.get(R[13]+o);}
 int readProvedCartByte(int at,int v){
   if(!(at==${later.index}&&v==17||at>=${initial.src}&&at<${initial.src+3}))throw new AssertionError();
   reads++;return v;
 }
}
public class Probe {
 static void test(Game g,int lane,int want){
   int reads=g.reads;java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.mem);
   int got=lane<0?Emitted.laterIndex(g):Emitted.laterStyle(g,lane);
   if(got!=want||g.reads-reads!=(want<0?0:1)||!old.equals(g.mem))throw new AssertionError("lane "+lane);
 }
 public static void main(String[] args){
   for(int slide:new int[]{0,40}){
     Game g=new Game();int[] r=g.R;
     int sp=r[13]=0x03007c00,id=3,player=0x0202e000;
     g.mem.put(${initial.holder+2},id);
     int row=${initial.arena}+12*id;
     g.mem.put(row,${initial.rows[2][0]});g.mem.put(row+4,${initial.rows[2][1]});
     g.mem.put(${later.cell},${later.callback});
     g.mem.put(${later.save2},player);g.mem.put(player,0xffc1);
     g.mem.put(${later.output},0xffbbc0c1);
     g.mem.put(sp+slide+28,${later.printReturn});
     g.mem.put(sp+slide+36,slide==0?${later.advanceReturns[0]}:${later.advanceReturns[1]});
     g.mem.put(sp+slide+48,${later.outer});g.mem.put(sp+slide+56,${later.invoke});
     if(slide==0){r[0]=id;r[1]=${later.index};r[4]=0;r[5]=${initial.holder};test(g,-1,17);
        r[4]=1;test(g,-1,-1);r[4]=0;r[1]++;test(g,-1,-1);r[1]--;}
     else{
       r[6]=${initial.src};r[14]=${later.link};
       g.mem.put(sp+4,id);g.mem.put(sp+36,${later.link});g.mem.put(sp+40,1);g.mem.put(sp+44,0);
       g.mem.put(sp+48,${initial.src});g.mem.put(sp+52,0);g.mem.put(sp+56,${later.output});
       int[] vals={1,2,9};for(int i=0;i<3;i++)test(g,i,vals[i]);
       if(Emitted.read(g,0)!=-1)throw new AssertionError("original initial owner");
       g.mem.put(sp+44,2);test(g,0,-1);g.mem.put(sp+44,0);g.mem.put(sp+4,id+1);test(g,0,-1);g.mem.put(sp+4,id);
     }
     for(int key:new int[]{row,row+4,${initial.holder+2},${later.cell},${later.save2},player,${later.output},
         sp+slide+28,sp+slide+36,sp+slide+48,sp+slide+56}){
         int old=g.mem.remove(key);test(g,slide==0?-1:1,-1);g.mem.put(key,old);}
     g.mem.put(${later.output},0xffbbfec1);test(g,slide==0?-1:2,-1);
   }
 }
}
`);
        run(process.env.JAVA||"java",["-Xmx128m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-d",tmp,path.join(tmp,"Probe.java")],{stdio:"inherit"});
        run(process.env.JAVA||"java",["-Xmx64m","-XX:ActiveProcessorCount=1","-cp",tmp,"Probe"],{stdio:"inherit"});
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
console.log("PASS two relocated later styles, only no-break variant zero, distinct stock caller and unchanged source");
