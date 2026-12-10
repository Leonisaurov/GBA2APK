"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {spawnSync}=require("node:child_process"),{source}=require("../trainer-transition-primary-ramp");
for(const d of [0,0x400]){
    const arena=0x03001000+d,sp=0x03007000+d,task=arena+160,target=0x08004001+d,
        own=0x08004101+d,par=0x08004201+d,scheduler=0x08004301+d,caller=0x08004401+d,
        bank=0x08201000+d,main=0x03003000+d,screen=0x08005001+d,up=0x08006001+d,down=up+8;
    const q={kind:"trainer-transition-primary-ramp",arena,callback:own,target,bank,targets:[up,down],
        primary:{type:11,phases:{caller,main,screen,child:scheduler,parent:par}}};
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"primary-ramp-"));
    try{
        const file=path.join(dir,"T.java"),J=String;
        const init=[[sp,task],[sp+4,arena],[sp+8,caller],[main+4,screen],[task+10,0],[task+12,0],
            [task+14,2],[task+16,2],[task+18,2],[task+22,0]];
        [[par,1,1,11],[scheduler,2,1,11],[target,4,1,0],[own,3,0,0]].forEach(([cb,pri,state,type],i)=>{
            const p=arena+40*(i+1);init.push([p,cb],[p+4,1],[p+7,pri],[p+8,state],[p+10,type]);});
        fs.writeFileSync(file,[
            "import java.util.*;class T{static class Game{int[] R=new int[16];Map<Integer,Integer> m=new HashMap<>();int reads;boolean owner=true;",
            "void p(int a,int v){m.put(a,v);}int rw(int a){return m.getOrDefault(a,0);}int rh(int a){return rw(a);}int rb(int a){return rw(a);}",
            "int copyStackWord(int i){return rw(R[13]+i);}boolean copyStackWordAvailable(int i){return m.containsKey(R[13]+i);}",
            "int readProvedCartWord(int p,int v){reads++;return v;}}",source(q,"g.owner"),
            "static void y(boolean x){if(!x)throw new AssertionError();}public static void main(String[] args){Game g=new Game();int[] r=g.R;",
            "r[13]="+J(sp)+";r[4]="+J(task)+";r[5]=r[0]="+J(bank)+";",
            ...init.map(([i,v])=>"g.p("+i+","+v+");"),
            "y(nativePrimaryRampPhase(g,r[0])=="+J(up)+");",
            "g.p("+J(task+8)+",1);r[0]="+J(bank+4)+";g.p("+J(task+22)+",16);",
            "y(nativePrimaryRampPhase(g,r[0])=="+J(down)+");",
            "g.p("+J(task+8)+",0);g.p("+J(task+14)+",1);g.p("+J(task+22)+",0);r[0]="+J(bank)+";",
            "y(nativePrimaryRampPhase(g,r[0])=="+J(up)+");",
            "r[0]="+J(bank+8)+";g.p("+J(task+8)+",2);y(nativePrimaryRampPhase(g,r[0])==-1);",
            "r[0]="+J(bank+4)+";g.p("+J(task+8)+",1);",
            ...[[task+18,1,2],[task+22,17,16],[task+14,9,1],[task+14,0,1],[sp+8,0,caller],[arena+120+7,3,4],[arena+80+10,10,11]].map(([i,x,y])=>
                "g.p("+i+","+x+");y(nativePrimaryRampPhase(g,r[0])==-1);g.p("+i+","+y+");"),
            "g.owner=false;y(nativePrimaryRampPhase(g,r[0])==-1);y(g.reads==3);}}"
        ].join("\n"));
        const j=spawnSync("java",[file],{encoding:"utf8"});t.equal(j.status,0,j.stderr||String(j.error));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS original two ramp phases and relocated priority3 child; adjacent words, invalid task state and wrong links rejected");
