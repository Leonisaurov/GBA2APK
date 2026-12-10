"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {spawnSync}=require("node:child_process"),{source,nominate}=require("../script-trainer-child-quest-state");
for(const d of [0,0x200]){
    const ctx=0x03000e00+d,sp=0x03007200+d,runner=0x08069300+d,base=0x08150000+d,end=base+512,
        state=0x02031000+d,result=state+10,taken=0x081a5000+d,ret=(runner+110)|1,
        special={at:0x08069800+d,cell:0x08152000+d,value:0x08111201+d,cursor:0x081a4fa9+d,lr:0x080697e1+d},
        variable={at:0x0806e000+d,cell:0x08157838+d,value:result,cursor:special.cursor+3,lr:0x0806a545+d},
        branch={at:0x0806a020+d,bank:0x083a7203+d,cursor:special.cursor+11,lr:0x0806a013+d},
        q={kind:"trainer-child-quest-state",ctx,runner,base,end,state,result,taken,readers:{special,variable,branch}};
    const R=0x08000000,rom=Buffer.alloc(0x4000),H=(a,v)=>rom.writeUInt16LE(v,a-R),B=(a,v)=>rom.writeUInt8(v,a-R),
        W=(a,v)=>rom.writeUInt32LE(v,a-R),engine={base:R+0xd00+d,end:R+0xf00+d},child=R+0x600+d,mode={child},
        cmp=R+0x300+d,go=R+0x400+d;
    B(child+10,0x20);B(child+13,0x20);B(child+16,0x21);B(child+21,0x22);
    H(child+11,0x38);H(child+14,0x187);H(child+17,0x800d);H(child+19,2);B(child+22,1);
    W(engine.base+0x80,R+0x200+d+1);W(engine.base+0x84,cmp+1);W(engine.base+0x88,go+1);
    H(cmp,0xb530);H(cmp+2,0x1c04);H(go,0xb530);H(go+2,0x1c05);H(go+4,0x68a8);H(go+6,0x7804);
    t.deepEqual(nominate(rom,{engine,mode}),[cmp+1,go+1]);
    B(child+27,0x5d);t.deepEqual(nominate(rom,{engine,mode}),[cmp+1,go+1]); // successor not owned
    B(child+22,0);t.deepEqual(nominate(rom,{engine,mode}),[]);B(child+22,1);
    H(go+6,0x7800);t.deepEqual(nominate(rom,{engine,mode}),[]);
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"quest-child-state-"));
    try{
        const file=path.join(dir,"T.java"),emit=source(q,"g.owner");t.ok(emit);t.equal(source(q,null),null);
        t.ok(!source({...q,branchShared:true},"g.owner").includes("readProvedCartByte"));
        fs.writeFileSync(file,[
            "import java.util.*;class T {",
            "static class Game{int[] R=new int[16];boolean owner=true;int reads;Map<Integer,Integer> m=new HashMap<>();",
            "int copyStackWord(int i){return m.getOrDefault(R[13]+i,-1);}boolean copyStackWordAvailable(int i){return m.containsKey(R[13]+i);}",
            "int rh(int a){return m.getOrDefault(a,0);}int rb(int a){return rh(a);}void p(int a,int v){m.put(a,v);}",
            "int readProvedCartWord(int p,int v){reads++;return v;}int readProvedCartByte(int p,int v){reads++;return v;}}",
            emit,"static void y(boolean b){if(!b)throw new AssertionError();}",
            `public static void main(String[] z){Game g=new Game();int[] r=g.R;r[13]=${sp};g.p(${ctx},256);g.p(${ctx+92},${base});g.p(${ctx+96},${end});`,
            `g.p(${ctx+8},${special.cursor});g.p(${sp},${ret});r[1]=${special.cell};r[4]=${ctx};r[14]=${special.lr};`,
            `y(trainerChildQuestState(g,${special.cell},${special.at})==${special.value});r[4]++;y(trainerChildQuestState(g,${special.cell},${special.at})<0);`,
            `g.p(${ctx+8},${variable.cursor});g.p(${sp},${ctx});g.p(${sp+4},0x1234);g.p(${sp+12},${variable.lr});
                g.p(${sp+16},${ctx});g.p(${sp+24},${ret});r[1]=${variable.cell};r[4]=r[6]=0x800d;r[5]=0x1234;r[14]=${variable.lr};`,
            `y(trainerChildQuestState(g,${variable.cell},${variable.at})==${result});r[6]=0x800f;y(trainerChildQuestState(g,${variable.cell},${variable.at})<0);`,
            `g.p(${ctx+8},${branch.cursor});g.p(${sp+8},${ret});r[2]=${taken};r[4]=1;r[5]=${ctx};r[14]=${branch.lr};`,
            `for(int s:new int[]{0,1,2,3,255}){int c=s<2?0:s==2?1:2;
                g.p(${state},s);g.p(${result},s);g.p(${ctx},256|(c<<16));r[3]=c;r[0]=${branch.bank}+c;
                y(trainerChildQuestState(g,r[0],${branch.at})==(s==2?1:0));
                g.p(${result},s^1);y(trainerChildQuestState(g,r[0],${branch.at})<0);g.p(${result},s);
                r[3]=(c+1)%3;y(trainerChildQuestState(g,r[0],${branch.at})<0);r[3]=c;r[2]++;
                y(trainerChildQuestState(g,r[0],${branch.at})<0);r[2]--;}`,
            `g.owner=false;y(trainerChildQuestState(g,r[0],${branch.at})<0);y(g.reads==7);}}`
        ].join("\n"));
        const j=spawnSync("java",[file],{encoding:"utf8"});t.equal(j.status,0,j.stderr||String(j.error));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS original Quest Log state, result pointer, and all three condition cases in two relocated JVM fixtures");
