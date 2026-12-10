"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync:run}=require("node:child_process"),{prepare,source}=require("../continue-object-script-lanes"),R=0x08000000;
for(const d of [0,0x180]){
    const rom=Buffer.alloc(0x5000),f=R+0x200+d,get=R+0x500+2*d,init=R+0x700+d,call=R+0xb00+2*d,
        mapBase=R+0x1200+d,header=R+0x1400+d,evt=R+0x1500+d,objects=R+0x1800+2*d,
        active=0x02038000+d,sPtr=0x03005010+d,layout=R+0x4400+d;
    const h=(p,v)=>rom.writeUInt16LE(v,p-R),w=(p,v)=>rom.writeUInt32LE(v>>>0,p-R),
        seq=(p,x)=>x.forEach((v,i)=>h(p+2*i,v)),
        bl=(p,t)=>{const n=t-p-4;h(p,0xf000|((n>>12)&2047));h(p+2,0xf800|((n>>1)&2047));},
        lit=(p,r,cell,x)=>{h(p,0x4800|(r<<8)|((cell-((p+4)&~3))>>2));w(cell,x);};
    seq(f,[0xb500,0,0x6841,0,0x6800,0x684a,0x238e,0x011b,0x18c1,0x233f,
        0x6910,0x6108,0x3218,0x3118,0x3b01,0x2b00,0xdaf8,0xbc01,0x4700]);
    lit(f+2,0,f+40,active);lit(f+6,0,f+44,sPtr);
    seq(get,[0x0400,0x0409,0,0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770]);
    lit(get+4,2,get+28,mapBase);
    seq(init,[0xb570,0,0,0x6829,0x2004,0x5608,0x0400,0x0c00,0x7949,0x0609,0x1609,0x0409,0x0c09,
        0,0,0x1c21,0xc84c,0xc14c,0xc84c,0xc14c,0x6800,0x6008,0x6829,0x8a60,0x8648]);
    lit(init+2,4,init+56,active);lit(init+4,5,init+60,sPtr);bl(init+26,get);
    h(call,0xb500);for(const i of [2,6,16,20,28,32,36,40,44,54,62,76])bl(call+i,get);
    bl(call+24,f);h(call+12,0x2003);h(call+14,0x7008);seq(call+48,[0x4900,0x2001,0x7008]);
    seq(call+58,[0x2801,0xd110]);h(call+80,0xe00b);seq(call+106,[0xbc01,0x4700]);
    w(header,layout);w(header+4,evt);w(evt,64);w(evt+4,objects);
    const data=new Map();
    for(let i=0;i<64;i++){
        const p=objects+24*i,v=i%4===0?0:R+0x4200+i;
        const row={localId:i+1,graphicsId:4,x:i,y:i,elevation:0,movement:1,rangeX:0,rangeY:0,
            trainer:0,trainerRange:1,script:v,flag:0x20};
        data.set(p,row);[i+1|4<<8,i|i<<16,0x100,0x10000,v,0x20].forEach((v,j)=>w(p+4*j,v));
    }
    const plan={groups:[0],records:[[layout,evt]],headerBegin:header,base:mapBase,events:new Map([[evt,{counts:[64,0,0,0],pointers:[objects,0,0,0]}]]),
        objectRows:data,warps:new Map(),coordinates:new Map(),backgrounds:new Map()};
    const world={plans:[plan],sites:new Map([[get+10,"R[0]=NativeWorldLayout.group0(g,R[0]);"]])}, q=prepare(rom,world);
    a(q);a.equal(q.values.length,64);a.equal(q.link,call+29);
    a.equal(prepare(rom,world,(p,n)=>p===objects+16+63*24&&n===4),null);
    for(const [p,hi] of [[call+12,0],[f+26,0],[init+34,0]]){
        const prev=rom.readUInt16LE(p-R);h(p,hi);a.equal(prepare(rom,world),null);h(p,prev);
    }
    const row=data.get(objects+63*24);data.delete(objects+63*24);a.equal(prepare(rom,world),null);data.set(objects+63*24,row);
    w(objects+16+63*24,123);a.equal(prepare(rom,world),null);w(objects+16+63*24,row.script);
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"continue-object-lanes-"));
    try{
        fs.writeFileSync(path.join(tmp,"Probe.java"),`
class Emitted { ${source(q)} }
class Game {
 int[] R=new int[16];int reads;
 java.util.Map<Integer,Integer> mem=new java.util.HashMap<>();
 boolean copyStackWordAvailable(int o){return mem.containsKey(R[13]+o);}
 int copyStackWord(int o){return mem.get(R[13]+o);}
 int readProvedCartWord(int a,int v){if((a-${objects}-16)%24!=0)throw new AssertionError();reads++;return v;}
}
public class Probe {
 static void check(Game g,long v){int n=g.reads;java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.mem);
    if(Emitted.load(g)!=v||g.reads-n!=(v<0?0:1)||!g.mem.equals(old))throw new AssertionError("scope");}
 public static void main(String[] args){
   Game g=new Game();int[] r=g.R;int save=0x02022004,sp=r[13]=0x03007800;
   g.mem.put(sp,${q.link});g.mem.put(${sPtr},save);g.mem.put(save+4,0xffaa0000);
   g.mem.put(${active},${layout});g.mem.put(${active+4},${evt});r[14]=${q.link};
   r[0]=save;
   for(int i=0;i<64;i++){
      r[1]=save+0x8e0+24*i;r[2]=${objects}+24*i;r[3]=63-i;
      int expect=i%4==0?0:0x08004200+i;
      check(g,expect);
      for(int rr:new int[]{1,2,3,14}){r[rr]^=4;check(g,-1);r[rr]^=4;}
      for(int key:new int[]{sp,${sPtr},${active},${active+4},save+4}){
          int old=g.mem.remove(key);check(g,-1);g.mem.put(key,old);}
      r[0]=expect; // Stock LDR overwrites the initial save pointer.
   }
 }
}
`);
        const j=process.env.JAVA||"java";
        run(j,["-Xmx128m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-d",tmp,path.join(tmp,"Probe.java")],{stdio:"inherit"});
        run(j,["-Xmx64m","-XX:ActiveProcessorCount=1","-cp",tmp,"Probe"],{stdio:"inherit"});
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
console.log("PASS two relocated Continue 64-lane loops, exact row/stride/caller corroboration, source and ownership negatives");
