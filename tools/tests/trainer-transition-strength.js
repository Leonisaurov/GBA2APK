"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {spawnSync}=require("node:child_process"),{source}=require("../trainer-transition-strength");
for(const d of [0,0x400]){
    const table=0x08200000+d,sp=0x03007000+d,opponent=0x02020000+d,mode=opponent+8,flags=mode+2,battle=mode+4,
        ctx=0x03000eb0+d,link=0x0808003f+d,links=[0x0807f883+d,0x080804ab+d,0x0806c2f3+d,0x08069887+d],
        count={site:0x0807fe80+d},format={site:0x0807fe8a+d},word={site:0x0807feb0+d},level={site:0x0807febc+d},
        id=15,row=table+40*id,party=0x08200100+d,cell=row+36;
    const req={kind:"trainer-transition-strength",transition:{opponent,table,mode,flags,battle,links,encounter:{quest:{ctx}}},
        link,readers:[count,format,word,level],rows:[{id,row,party,cell,path:{word,level},count:1,format:0,level:11}]};
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"strength-jvm-"));
    try{
        const file=path.join(dir,"T.java"),J=n=>String(n);
        fs.writeFileSync(file,[
            "import java.util.*;class T {static class Game{int[] R=new int[16];boolean owner=true;int reads;",
            "Map<Integer,Integer> m=new HashMap<>();void p(int x,int v){m.put(x,v);}int rw(int x){return m.getOrDefault(x,0);}",
            "int rb(int x){return rw(x);}int rh(int x){return rw(x);}int copyStackWord(int i){return rw(R[13]+i);}",
            "boolean copyStackWordAvailable(int i){return m.containsKey(R[13]+i);}",
            "int readProvedCartByte(int p,int v){reads++;return v;}int readProvedCartWord(int p,int v){reads++;return v;}}",
            source(req,"g.owner"),"static void y(boolean x){if(!x)throw new AssertionError();}",
            "public static void main(String[] args){Game g=new Game();int[] r=g.R;r[13]="+J(sp)+";r[4]=1;r[5]="+J(table)+";r[14]="+J(link)+";",
            ...[[opponent,id],[mode,9],[flags,3],[battle,24],[sp,opponent],[sp+4,1],[sp+8,link],
              [sp+24,links[0]],[sp+28,links[1]],[sp+32,ctx],[sp+36,links[2]],[sp+40,links[3]]].map(([p,v])=>"g.p("+J(p)+","+J(v)+");"),
            "r[0]="+J(row+32)+";r[2]="+J(row)+";r[1]="+J(id*40)+";y(trainerStrength(g,r[0],"+J(count.site)+")==1);",
            "r[0]=1;y(trainerStrength(g,r[2],"+J(format.site)+")==0);",
            "r[0]="+J(cell)+";y(trainerStrength(g,r[0],"+J(word.site)+")=="+J(party)+");",
            "r[0]=r[1]="+J(party)+";r[2]=0;y(trainerStrength(g,r[0]+2,"+J(level.site)+")==11);",
            "r[2]=1;y(trainerStrength(g,r[0]+2,"+J(level.site)+")<0);r[2]=0;",
            "y(trainerStrength(g,r[0]+10,"+J(level.site)+")<0);",
            "g.p("+J(sp+32)+",0);y(trainerStrength(g,r[0]+2,"+J(level.site)+")<0);",
            "y(g.reads==4);}}"
        ].join("\n"));
        const j=spawnSync("java",[file],{encoding:"utf8"});a.equal(j.status,0,j.stderr||String(j.error));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS relocated native trainer aggregate count, format, pointer and first level");
