"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
      {execFileSync}=require("node:child_process"),{source}=require("../trainer-battle-music");
for(const d of [0,0x200]){
    const arena=0x03004200+d,task=0x08001235+d,flags=0x02001300+d,id=flags+4,ctx=0x03002000+d,
        trainerTable=0x08108800+d,links=[[0,0x08001201+d],[8,0x08002101+d],[12,flags],
            [20,0x08003101+d],[24,0x08004101+d],[28,ctx],[32,0x08005201+d],[36,0x08006101+d]],
        rows=[5,7,9].map((id,i)=>({id,row:trainerTable+40*id,classByte:72+i}));
    const q={kind:"native-trainer-battle-music",arena,task,flags,id,ctx,trainerTable,links,rows};
    const code=source(q,"g.owner"),dir=fs.mkdtempSync(path.join(os.tmpdir(),"battle-music-native-")),f=path.join(dir,"T.java");
    t.equal(source(q,null),null);t.ok(code);
    try{
        fs.writeFileSync(f,[
            "class T{static class Game{int[] R=new int[16];boolean owner=true;int reads;",
            "java.util.Map<Integer,Integer> m=new java.util.HashMap<>();",
            "int rw(int p){return m.getOrDefault(p,0);}int rb(int p){return rw(p);}int rh(int p){return rw(p);}",
            "int copyStackWord(int o){return rw(R[13]+o);}boolean copyStackWordAvailable(int o){return m.containsKey(R[13]+o);}",
            "int readProvedCartByte(int p,int expected){reads++;return expected;}void p(int a,int v){m.put(a,v);}}",
            code,"static void y(boolean b){if(!b)throw new AssertionError();}",
            "public static void main(String[] args){Game g=new Game();int[] r=g.R;int sp=0x03007000;",
            "r[13]=sp;r[14]="+links[0][1]+";r[2]="+trainerTable+";g.p("+flags+",24);g.p(sp+4,11);",
            ...links.map(([o,v])=>"g.p(sp+"+o+","+v+");"),
            "int a="+(arena+40)+";g.p(a,"+task+");g.p(a+4,1);g.p(a+7,1);g.p(a+8,0);g.p(a+10,11);",
            ...rows.map(row=>"r[0]="+row.row+";r[1]="+row.id+";g.p("+id+","+row.id+");y(battleMusicClass(g)=="+row.classByte+");"),
            "r[0]++;y(battleMusicClass(g)<0);r[0]--;r[14]++;y(battleMusicClass(g)<0);r[14]--;",
            "g.p(a+8,1);y(battleMusicClass(g)<0);g.p(a+8,0);g.p(a+10,4);y(battleMusicClass(g)<0);g.p(a+10,11);",
            "g.p(a+40,"+task+");g.p(a+44,1);g.p(a+47,1);g.p(a+50,11);y(battleMusicClass(g)<0);g.p(a+44,0);",
            "g.owner=false;y(battleMusicClass(g)<0);y(g.reads==3);}}"
        ].join("\n"));
        execFileSync("java",[f],{stdio:"inherit"});
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("native trainer BGM: two relocated trainer reloads, absent/duplicate caller and wrong-task denials");
