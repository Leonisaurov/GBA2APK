"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),
      {execFileSync}=require("node:child_process"),{source}=require("../battle-sprite-template-copy");
for(const z of [0,0x500]){
    const q={kind:"battle-sprite-template-copy",base:0x08104900+z,holder:0x02001100+z,main:0x030030f0+z,
        entry:0x08001101+z,caller:0x0800113d+z,plan:0};
    const java=source(q);assert.ok(java);assert.equal(source({...q,plan:null}),null);
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"native-battle-templates-")),f=path.join(dir,"T.java");
    try{
        fs.writeFileSync(f,[
            "class T {static class Game{int[] R=new int[16];java.util.Map<Integer,Integer> m=new java.util.HashMap<>();",
            "int rw(int p){return m.getOrDefault(p,0);}int copyStackWord(int o){return rw(R[13]+o);}",
            "boolean copyStackWordAvailable(int o){return m.containsKey(R[13]+o);}void p(int a,int x){m.put(a,x);}}",
            "static class NativeWindowLayout{static int template0(Game g,int p,int field){return 2*p+field;}}",java,
            "static void y(boolean b){if(!b)throw new AssertionError();}public static void main(String[] x){Game g=new Game();int[] r=g.R;",
            "int base="+q.base+",dst=0x02008000,sp=0x03007000;r[13]=sp;g.p(sp+28,"+q.caller+");",
            "g.p("+(q.main+4)+","+q.entry+");g.p("+q.holder+",dst);",
            "for(int i=0;i<4;i++){r[6]=i;for(int half=0;half<2;half++){int p=base+24*i+12*half;r[0]=p;r[1]=dst+20+24*i+12*half;",
            "y(battleSpriteTemplate(g,half==1));y(r[0]==p+12);y(r[2]==2*p+3*half);y(r[5]==2*(p+4)+1+3*half);y(r[7]==2*(p+8)+2+3*half);}}",
            "r[6]=0;r[0]=base;r[1]=dst+24;y(!battleSpriteTemplate(g,false));y(r[0]==base);",
            "r[1]=dst+20;g.p(sp+28,0);y(!battleSpriteTemplate(g,false));g.p(sp+28,"+q.caller+");",
            "g.p("+(q.main+4)+",0);y(!battleSpriteTemplate(g,false));g.p("+(q.main+4)+","+q.entry+");",
            "r[6]=4;y(!battleSpriteTemplate(g,false));g.p("+q.holder+",0x0203fff0);r[6]=0;y(!battleSpriteTemplate(g,false));}}"
        ].join("\n"));
        execFileSync("java",[f],{stdio:"inherit"});
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("native battle sprite templates: four slots, two transfers, two placements and wrong-call denials");
