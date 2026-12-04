"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {spawnSync}=require("node:child_process"),{source}=require("../trainer-transition-primary-type");
for(const d of [0,0x320]){
    const arena=0x03001000+d,sp=0x03007000+d,c=arena+200,p=arena+160,phaseSite=0x08004000+d,
        child=0x08002001+d,parent=0x08002101+d,caller=0x08002201+d,table=0x08210000+d,
        main=0x03000c00+d,screen=0x08006001+d,vec=table+128,cell=vec+44,target=0x08002301+d,
        site0=0x08007000+d,site1=0x08007100+d,phases={arena,site:phaseSite,child,parent,caller,table,main,screen};
    const q={kind:"trainer-transition-primary-type",type:11,phases,vec,cell,target,readers:[{site:site0},{site:site1}]};
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"primary-transition-"));
    try{
        const file=path.join(dir,"T.java");
        fs.writeFileSync(file,[
            "import java.util.*;class T{static class Game{int[] R=new int[16];Map<Integer,Integer> m=new HashMap<>();boolean owner=true;int reads;",
            "void p(int a,int v){m.put(a,v);}int rw(int a){return m.getOrDefault(a,0);}int rb(int a){return rw(a);}int rh(int a){return rw(a);}",
            "int copyStackWord(int i){return rw(R[13]+i);}boolean copyStackWordAvailable(int i){return m.containsKey(R[13]+i);}",
            "int readProvedCartWord(int p,int v){reads++;return v;}}",source(q,"g.owner"),
            "static void y(boolean v){if(!v)throw new AssertionError();}public static void main(String[] args){Game g=new Game();int[] r=g.R;",
            ...[[13,sp],[4,c],[0,cell],[1,vec],[2,10],[5,table],[14,0]].map(([i,v])=>"r["+i+"]="+v+";"),
            ...[[sp,c],[sp+4,(phaseSite+8)|1],[sp+8,c],[sp+12,arena],[sp+16,caller],[main+4,screen],
              [c,child],[c+4,1],[c+7,2],[c+8,0],[c+10,11],[p,parent],[p+4,1],[p+7,1],[p+8,1],[p+10,11]].map(([i,v])=>"g.p("+i+","+v+");"),
            "y(nativePrimaryTransitionType(g,"+cell+","+site0+")=="+target+");y(nativePrimaryTransitionType(g,"+cell+","+site1+")==-1);",
            "g.p("+(c+8)+",1);y(nativePrimaryTransitionType(g,"+cell+","+site1+")=="+target+");",
            "g.p("+(c+8)+",2);y(nativePrimaryTransitionType(g,"+cell+","+site1+")==-1);g.p("+(c+8)+",1);",
            "y(nativePrimaryTransitionType(g,"+(cell+4)+","+site1+")==-1);",
            ...[[p+10,10,11],[c+7,4,2],[sp+4,0,(phaseSite+8)|1],[sp+16,0,caller]].map(([i,v,old])=>
                "g.p("+i+","+v+");y(nativePrimaryTransitionType(g,"+cell+","+site1+")==-1);g.p("+i+","+old+");"),
            "g.owner=false;y(nativePrimaryTransitionType(g,"+cell+","+site1+")==-1);y(g.reads==2);}}"
        ].join("\n"));
        const j=spawnSync("java",[file],{encoding:"utf8"});t.equal(j.status,0,j.stderr||String(j.error));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS relocated original type-11 phase-0/1 reader with exact task and stack provenance");
