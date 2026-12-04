"use strict";
const {source}=require("../quest-log-scratch-name"),t=require("node:assert/strict"),
    fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process");
for(const d of [0,0x300]){
    const base=0x08106000+d,id=19,at=base+11*id,sp=0x03007000,heap=0x02012300+d,
        q={kind:"quest-log-scratch-species-name",name:"scratch",id,base,at,bytes:[34,46,255],
            returns:[0x08100401,0x08101201,0x08101801,0x08101c01,0x08102401,0x08103101].map(a=>a+d)};
    const links=[16,80,132,180,188,196],dir=fs.mkdtempSync(path.join(os.tmpdir(),"quest-name-java-"));
    try{
        const file=path.join(dir,"T.java");
        fs.writeFileSync(file,[
            "import java.util.*;class T {",
            "static class Game{int[] R=new int[16];Map<Integer,Integer> m=new HashMap<>();int reads;",
            "int copyStackWord(int d){return m.getOrDefault(d,-1);}boolean copyStackWordAvailable(int d){return m.containsKey(d);}",
            "int ldrh(int p){return m.getOrDefault(p-R[13],-1);}int readProvedCartByte(int p,int v){reads++;return v;}}",
            source(q),
            'static void eq(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}',
            "public static void main(String[] a){Game g=new Game();int[] r=g.R;",
            `r[13]=${sp};r[6]=${sp+20};r[7]=${base};r[5]=${id};r[12]=412;r[14]=${q.returns[0]};`,
            `g.m.put(12,${heap});g.m.put(56,${heap});g.m.put(32,0);g.m.put(34,${id});`,
            ...links.map((o,k)=>`g.m.put(${o},${q.returns[k]});`),
            `for(int i=0;i<3;i++){r[1]=i;r[2]=r[4]=r[6]+i;r[3]=${at}+i;eq(scratch(g,r[3]),new int[]{34,46,255}[i]);}`,
            "for(int k:new int[]{1,2,3,4,5,6,7,12,13,14}){int old=r[k];r[k]+=1;eq(scratch(g,r[3]),-1);r[k]=old;}",
            "for(int k:new int[]{12,16,32,34,56,80,132,180,188,196}){int old=g.m.remove(k);eq(scratch(g,r[3]),-1);g.m.put(k,old);}",
            "for(int k:new int[]{12,16,34,56,80,132,180,188,196}){int old=g.m.get(k);g.m.put(k,old+4);eq(scratch(g,r[3]),-1);g.m.put(k,old);}",
            "eq(scratch(g,r[3]+1),-1);r[1]=3;r[2]=r[4]=r[6]+3;r[3]++;eq(scratch(g,r[3]),-1);eq(g.reads,3);}}"
        ].join("\n"));
        const j=spawnSync("java",[file],{encoding:"utf8"});
        t.equal(j.status,0,j.stderr??String(j.error));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS scratch-name six exact frames, heap identity, glyph bounds and miss fallback in two layouts");
