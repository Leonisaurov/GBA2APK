"use strict";
const z=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {spawnSync}=require("node:child_process"),{emitGate,emitPeekGate}=require("../script-rival-battle-compact-owner");
for(const d of [0,0x400]){
    const bind={base:0x08150800+d,end:0x08150a00+d,runner:0x08069500+d},
        common=0x08169000+d,offset=common+26,ctx=0x03000e00+d,arena=0x02010000+d,
        saveSlot=0x03005000+d,save=0x02020000+d,header=0x02003000+d,events=0x08350800+d,store=0x02034000+d,
        mode=0x03006000+d,child=0x081a4000+d,text=0x08182000+d,slot=0x03005100+d,
        rival=8,group=4,number=3,tile={entry:common-20,x:6,y:4,z:3,lane:2},held=offset+8,
        y={tag:0x0806b800+d|1,width:164,contextSlot:slot},rel={...bind,kind:"starter-rival-field-release",ctx,flag:{mode,offset:220,mask:4},dialogue:{
            approach:{id:rival},reward:{give:{kind:"starter-give-native",native:{count:store+120,storage:store},records:[{operands:[1,5]}]}}}};
    rel.removal={...bind,kind:"rival-removal-state-proof",custody:{selector:1},n:{save:saveSlot,arena,headerRam:header}};
    const trigger={...bind,kind:"rival-battle-coordinate-trigger",release:rel,group,number,events,common,tiles:[tile],
        branches:[{selector:1}],phase:{variable:0x4055,value:3},permanent:0x4031,scratch:0x4002,opening:{offset:common,frontier:common+6}};
    const m={...bind,kind:"rival-battle-initial-motion",trigger,offset:common+6,frontier:offset};
    const recs=[{}, {}, {}, {}, {nativeYield:y}, {}],
        c={...bind,parent:offset,continuation:held,child,childCursor:child+5,buttonReturnCursor:child+7,source:text,records:recs},
        close={offset:held,opcode:0x68,kind:"close-message"},edge={site:0x0806b900+d,parentSite:0x0806b914+d,returnLink:y.tag+30,
            contextSlot:slot,child:child+7,childOpcode:3,parent:held,parentOpcode:close.opcode};
    const q={...bind,kind:"rival-battle-compact-owner",ctx,offset,frontier:held+1,motion:m,compact:c,close,edge,
        text:{source:text,placeholders:[6,1]},records:[recs[0],recs[1],close],child:recs.slice(2)};
    const render=emitGate(m,q,tile),peek=emitPeekGate(m,q,tile);
    z.ok(render&&peek);
    z.equal(emitGate(m,{...q,motion:{...m}},tile),null);
    z.equal(emitGate(m,{...q,frontier:held+2},tile),null);
    z.equal(emitGate(m,{...q,text:{...q.text,placeholders:[6]}},tile),null);
    z.equal(emitPeekGate(m,q,tile,{...edge}),null);
    z.equal(emitPeekGate(m,{...q,edge:{...edge,parentOpcode:close.opcode+1}},tile),null);
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"battle-compact-owner-"));
    try{
        const file=path.join(tmp,"T.java"),sp=0x03007200,world=group|(number<<8),pos=tile.x|(tile.y<<16),
            inside=(tile.x+7)|((tile.y+7)<<16),playerTag=255|(number<<8)|(group<<16)|(tile.z<<28),
            rivalTag=rival|(number<<8)|(group<<16),phase=2*trigger.phase.variable-0x7000,
            perm=2*trigger.permanent-0x7000,lane=2*trigger.scratch-0x7000;
        fs.writeFileSync(file,[
            "import java.util.*;class T {",
            "static class Game{int[] R=new int[16];Map<Integer,Integer> m=new HashMap<>();",
            "int copyStackWord(int d){return m.getOrDefault(R[13]+d,-1);}boolean copyStackWordAvailable(int d){return m.containsKey(R[13]+d);}",
            "int rb(int p){return m.getOrDefault(p,0);}int rh(int p){return rb(p);}void put(int p,int v){m.put(p,v);}}",
            render("script"),peek("peek"),"static void req(boolean x){if(!x)throw new AssertionError();}",
            `public static void main(String[] args){Game g=new Game();g.R[13]=${sp};g.put(${saveSlot},${save});g.put(${header+4},${events});`,
            `g.put(${save},${pos});g.put(${save+4},${world});g.put(${save+phase&~3},0);g.put(${save+phase},3);g.put(${save+perm&~3},0);g.put(${save+perm},1);`,
            `g.put(${save+lane&~3},0);g.put(${save+lane},${tile.lane});g.put(${save+220},0);g.put(${store+120},1);g.put(${store+84},5);`,
            ...Array.from({length:16},(_,i)=>`g.put(${arena+36*i},0);`),
            `g.put(${arena},1);g.put(${arena+8},${playerTag});g.put(${arena+16},${inside});g.put(${arena+36},1);g.put(${arena+44},${rivalTag});`,
            `g.put(${ctx},256);g.put(${ctx+8},${offset});g.put(${ctx+92},${bind.base});g.put(${ctx+96},${bind.end});req(script(g)&&!peek(g));`,
            `g.put(${ctx+8},${held});req(!script(g));g.put(${ctx+100},${text});req(script(g));`,
            `g.put(${ctx+8},${held+1});req(!script(g));g.put(${ctx+8},${child+5});g.put(${ctx},257);req(!script(g));`,
            `g.put(${ctx+12},${held});req(script(g)&&!peek(g));g.put(${ctx+12},${held+1});req(!script(g));g.put(${ctx+12},${held});`,
            `g.put(${ctx},513);g.put(${ctx+4},${y.tag});g.put(${ctx+8},${edge.child});g.put(${slot},${ctx});g.put(${sp},${edge.returnLink});g.put(${sp+4},${ctx});`,
            `g.R[0]=${held};g.R[2]=${ctx};g.R[4]=${slot};g.R[14]=${edge.returnLink};req(!script(g)&&peek(g));`,
            `for(int a:new int[]{${ctx+4},${ctx+8},${ctx+12},${ctx+100},${slot},${sp},${sp+4},${save+lane}}){int v=g.m.get(a);g.put(a,v+1);req(!peek(g));g.put(a,v);}`,
            `g.put(${arena+72},1);g.put(${arena+80},${rivalTag});req(!peek(g));g.put(${arena+72},0);g.put(${arena+36},0);req(!peek(g));`,
            "}}"
        ].join("\n"));
        const j=spawnSync("java",[file],{encoding:"utf8"});z.equal(j.status,0,j.stderr||String(j.error));
    }finally{fs.rmSync(tmp,{force:true,recursive:true});}
}
console.log("PASS battle compact command owner and separate mode-2 native peek in two JVM layouts");
