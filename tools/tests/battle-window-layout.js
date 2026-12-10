"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
      {execFileSync}=require("node:child_process"),{source}=require("../battle-window-layout");
for(const z of [0,0x600]){
    const p={kind:"native-battle-window-layout",base:0x0810a100+z,main:0x03002a00+z,entry:0x08003201+z,
        rows:[[0x08390300,0x00400502],[0x00351900,0x00880500],[255,0]],
        links:[[36,0x08004101+z],[40,0x08005101+z],[44,0x08006101+z],[60,0x08007101+z]]},sp=0x03007000;
    const code=source(p),dir=fs.mkdtempSync(path.join(os.tmpdir(),"battle-layout-")),f=path.join(dir,"T.java");
    t.ok(code);t.equal(source(null),null);
    try{
        fs.writeFileSync(f,[
            "class T {static class Game{int[] R=new int[16];int reads;java.util.Map<Integer,Integer> m=new java.util.HashMap<>();",
            "int rw(int a){return m.getOrDefault(a,0);}boolean copyStackWordAvailable(int p){return m.containsKey(R[13]+p);}",
            "int copyStackWord(int p){return rw(R[13]+p);}void p(int a,int v){m.put(a,v);}",
            "int readProvedCartWord(int p,int v){reads++;return v;}int readProvedCartByte(int p,int v){reads++;return v;}}",code,
            "static void y(boolean b){if(!b)throw new AssertionError();}public static void main(String[] x){Game g=new Game();",
            "int b="+p.base+";g.R[5]=g.R[6]=b;g.R[13]="+sp+";g.p("+(p.main+4)+","+p.entry+");",
            ...p.links.map(([o,v])=>"g.p("+(sp+o)+","+v+");"),
            "y(battleWindowField(g,b,3,1,true)==8);y(battleWindowField(g,b,4,1,false)==2);",
            "y(battleWindowField(g,b,0,4,false)=="+p.rows[0][0]+"L);",
            "g.R[8]=1;g.R[5]=0x1000;g.R[6]=b+8;y(battleWindowField(g,b+8,3,1,false)==0);y(battleWindowField(g,b+8,4,1,false)==0);",
            "y(battleWindowField(g,b,3,1,false)==-1L);g.R[8]=2;g.R[6]=b+16;y(battleWindowField(g,b+16,0,1,false)==255);",
            "y(battleWindowField(g,b+16,0,4,false)==-1L);g.R[8]=3;g.R[6]=b+24;y(battleWindowField(g,b+24,0,1,false)==-1L);",
            "g.R[8]=0;g.p("+(sp+60)+",0);y(battleWindowField(g,b,0,1,true)==-1L);y(g.reads==6);}}"
        ].join("\n"));
        execFileSync("java",[f],{stdio:"inherit"});
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("native tall battle windows: two layouts, valid blank placeholder and sentinel-only byte");
