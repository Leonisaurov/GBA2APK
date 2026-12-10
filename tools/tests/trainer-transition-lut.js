"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),
      {execFileSync}=require("node:child_process"),{prepare,source}=require("../trainer-transition-lut");
for(const z of [0,0x700]){
    const rom=Buffer.alloc(0x2200),R=0x08000000,A=p=>R+z+p,p=0x400,table=0xa00,
        ram=0x02002100+z,ctx=0x03000500+z;
    const h=(p,...xs)=>xs.forEach((v,i)=>rom.writeUInt16LE(v,z+p+2*i)),
          w=(p,v)=>rom.writeUInt32LE(v>>>0,z+p),
          lit=(p,at,v)=>{h(p,0x4800|((at-((p+4)&~3))>>2));w(at,v);},
          bl=(p,q)=>{const d=(q-p-4)>>1;h(p,0xf000|(d>>11&2047),0xf800|(d&2047));};
    h(p,0x7e00,0x2501,0x2801,0xd100,0x2502);bl(p+10,p+112);
    h(p+14,0x0600,0x0e06,0x8820,0x1c29);bl(p+22,p+124);
    h(p+26,0x1c04,0x0624,0x0e24,0x1c28);bl(p+34,p+140);
    h(p+38,0x0600,0x0e00,0x4284,0xd306);
    lit(p+46,p+56,A(table));h(p+48,0x0071,0x3001,0xe004);
    lit(p+60,p+76,A(table));h(p+62,0x0071,0x1809,0x7808,0xbc70,0xbc02,0x4708);
    for(let i=0;i<8;i++)rom.writeUInt8(i*2+1,table+z+i);
    const rows={kind:"trainer-transition-row-bytes",reader:A(p-144),rows:[{id:7,row:A(0xd00)},{id:9,row:A(0xd50)},{id:11,row:A(0xda0)}],
        encounter:{quest:{ctx}},mode:ram,flags:ram+2,battle:ram+4,opponent:ram+8,links:[A(0x1301),A(0x1401),A(0x1501),A(0x1601)]};
    const q=prepare(rom,rows);
    t.deepEqual(q.values,[1,3,5,7,9,11,13,15]);t.equal(q.site,A(p+66));
    t.equal(prepare(rom,rows,a=>a===A(table)),null);
    for(const [at,v] of [[p+10,0],[p+50,0x3000],[p+62,0x0031],[p+66,0x7800]]){
        const copy=Buffer.from(rom);copy.writeUInt16LE(v,z+at);t.equal(prepare(copy,rows),null);
    }
    const mismatch=Buffer.from(rom);mismatch.writeUInt32LE(A(table+4),z+p+76);
    t.equal(prepare(mismatch,rows),null);
    const j=fs.mkdtempSync(path.join(os.tmpdir(),"trainer-type-jvm-")),file=path.join(j,"T.java");
    try{
        fs.writeFileSync(file,[
            "class T {static class Game{int[] R=new int[16];boolean owner=true;int reads;",
            "java.util.Map<Integer,Integer> m=new java.util.HashMap<>();int rb(int p){return m.getOrDefault(p,0);}",
            "int rh(int p){return rb(p);}int rw(int p){return rb(p);}int copyStackWord(int o){return rb(R[13]+o);}",
            "boolean copyStackWordAvailable(int o){return m.containsKey(R[13]+o);}void p(int a,int v){m.put(a,v);}",
            "int readProvedCartByte(int p,int v){reads++;return v;}}",
            source(q,"g.owner"),
            "static void y(boolean b){if(!b)throw new AssertionError();}",
            "public static void main(String[] args){Game g=new Game();int[] r=g.R;int sp=0x03007000;",
            "r[13]=sp;r[14]=0x08001349;g.p("+ram+",9);g.p("+(ram+2)+",3);g.p("+(ram+4)+",24);g.p("+(ram+8)+",9);",
            ...[[12,rows.links[0]],[16,rows.links[1]],[20,ctx],[24,rows.links[2]],[28,rows.links[3]]].map(([o,v])=>"g.p(sp+"+o+","+v+");"),
            "int base="+A(table)+";for(int env=0;env<4;env++)for(int col=0;col<2;col++){int i=2*env+col;",
            "r[6]=env;r[0]=base+col;r[1]=base+i;y(trainerTransitionType(g)==2*i+1);",
            "r[1]=base+((i+1)%8);y(trainerTransitionType(g)==-1);r[1]=base+i;",
            "g.p(sp+12,0);y(trainerTransitionType(g)==-1);g.p(sp+12,"+rows.links[0]+");r[14]++;}",
            "r[6]=-1;y(trainerTransitionType(g)==-1);r[6]=4;y(trainerTransitionType(g)==-1);r[6]=3;",
            "r[0]=base+2;y(trainerTransitionType(g)==-1);r[0]=base+1;",
            "g.p(sp+20,0);y(trainerTransitionType(g)==-1);g.p(sp+20,"+ctx+");",
            "g.owner=false;y(trainerTransitionType(g)==-1);y(g.reads==8);}}"
        ].join("\n"));
        execFileSync("java",[file],{stdio:"inherit"});
    }finally{fs.rmSync(j,{recursive:true,force:true});}
}
console.log("native trainer transition table: all 8 cells, two placements, exact caller and foreign-selector denials");
