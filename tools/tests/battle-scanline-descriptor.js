"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
      {execFileSync}=require("node:child_process"),{source}=require("../battle-scanline-descriptor");
for(const d of [0,0x580]){
    const q={kind:"native-battle-scanline-descriptor",data:0x08195000+d,values:[0x04000010,0xa2600001,1],
        flags:0x02002600+d,entry:0x08006401+d,main:0x030030f0+d,link:0x08006445+d},sp=0x03007000;
    const code=source(q);t.ok(code);t.equal(source(null),null);
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"native-scanline-desc-")),f=path.join(dir,"T.java");
    try{
        fs.writeFileSync(f,[
            "class T {static class Game{int[] R=new int[16];java.util.Map<Integer,Integer> m=new java.util.HashMap<>();int reads;",
            "int rw(int p){return m.getOrDefault(p,0);}boolean copyStackWordAvailable(int o){return m.containsKey(R[13]+o);}",
            "int copyStackWord(int o){return rw(R[13]+o);}void p(int a,int b){m.put(a,b);}",
            "int readProvedCartWord(int p,int x){reads++;return x;}}",code,
            "static void y(boolean b){if(!b)throw new AssertionError();}public static void main(String[] args){Game g=new Game();",
            "g.R[13]="+sp+";g.R[4]="+q.data+";g.p("+q.flags+",24);g.p("+(q.main+4)+","+q.entry+");g.p("+(sp+12)+","+q.link+");",
            ...q.values.map((v,i)=>"y(battleScanlineDescriptor(g,"+i+")=="+v+"L);"),
            "y(battleScanlineDescriptor(g,3)==-1);g.R[4]+=4;y(battleScanlineDescriptor(g,1)==-1);g.R[4]-=4;",
            "g.p("+(sp+12)+",0);y(battleScanlineDescriptor(g,0)==-1);g.p("+(sp+12)+","+q.link+");",
            "g.p("+q.flags+",28);y(battleScanlineDescriptor(g,0)==-1);y(g.reads==3);}}"
        ].join("\n"));
        execFileSync("java",[f],{stdio:"inherit"});
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("native scanline descriptor: three words, two relocated callers, unsigned control preserved");
