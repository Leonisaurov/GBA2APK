"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {spawnSync}=require("node:child_process"),{source}=require("../trainer-transition-phases");
for(const d of [0,0x340]){
    const sp=0x03007100+d,arena=0x03001000+d,child=0x08007201+d,parent=0x08007301+d,table=0x08123400+d,
        main=0x03003100+d,screen=0x08007801+d,caller=0x08007401+d,tasks=[arena+40,arena+120,arena+200],
        targets=[0x08009001+d,0x08009101+d,0x08009201+d,0x08009301+d],type=11;
    const q={kind:"trainer-transition-phase-destinations",arena,table,child,parent,main,screen,caller,targets,
        lut:{values:[9,type,6,2,0,1,3,4]}};
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"phase-table-jvm-"));
    try{
        const p=path.join(dir,"T.java"),[p0,c0,c1]=tasks,J=String;
        fs.writeFileSync(p,[
            "import java.util.*;class T {static class Game{int[] R=new int[16];boolean owner=true;int reads;",
            "Map<Integer,Integer> m=new HashMap<>();void p(int x,int v){m.put(x,v);}int rw(int x){return m.getOrDefault(x,0);}",
            "int rb(int x){return rw(x);}int rh(int x){return rw(x);}int copyStackWord(int i){return rw(R[13]+i);}",
            "boolean copyStackWordAvailable(int i){return m.containsKey(R[13]+i);}",
            "int readProvedCartWord(int p,int v){reads++;return v;}}",source(q,"g.owner"),
            "static void y(boolean x){if(!x)throw new AssertionError();}",
            "public static void main(String[] args){Game g=new Game();int[] r=g.R;r[13]="+J(sp)+";r[4]="+J(c0)+";r[5]="+J(table)+";r[14]=0;",
            ...[[sp+8,caller],[main+4,screen],[p0,parent],[p0+4,1],[p0+7,1],[p0+8,1],[p0+10,type],
              [c0,child],[c0+4,1],[c0+7,2],[c0+10,type]].map(([p,v])=>"g.p("+J(p)+","+J(v)+");"),
            ...targets.map((t,i)=>"g.p("+J(c0+8)+","+i+");r[0]="+J(table+4*i)+";y(nativePhaseDestination(g,r[0])=="+J(t)+");"),
            "g.p("+J(c0+8)+",4);r[0]="+J(table+16)+";y(nativePhaseDestination(g,r[0])==-1);",
            "g.p("+J(c0+8)+",0);r[0]="+J(table)+";",
            ...[[p0+10,7,type],[c0+7,1,2],[p0+8,0,1],[sp+8,caller+2,caller],[main+4,screen+2,screen]].map(([p,v,normal])=>
                "g.p("+J(p)+","+J(v)+");y(nativePhaseDestination(g,r[0])==-1);g.p("+J(p)+","+J(normal)+");"),
            "g.p("+J(c1)+","+J(child)+");g.p("+J(c1+4)+",1);y(nativePhaseDestination(g,r[0])==-1);",
            "g.p("+J(c1+4)+",0);g.owner=false;y(nativePhaseDestination(g,r[0])==-1);y(g.reads==4);}}"
        ].join("\n"));
        const j=spawnSync("java",[p],{encoding:"utf8"});a.equal(j.status,0,j.stderr||String(j.error));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS four original scheduler phase destinations from two relocated tasks, wrong phases and callers rejected");
