"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,hex=x=>"0x"+(x>>>0).toString(16);
const ext=(p,n)=>p>=0x02000000&&p<=0x02040000-n;
const ram=(p,n)=>ext(p,n)||p>=0x03000000&&p<=0x03008000-n;
const over=(a,n,b,m)=>a<b+m&&b<a+n;

// Input is exclusively a committed movement structure/read pair. The
// caller can run this on candidates for code nomination, but may only
// install sites after native movement ownership and the late role fence.
function prepare(rom,pairs,isProtected){
    const sites=new Map(),opcodes=new Map(),cells=[],targets=new Set();
    if(!Array.isArray(pairs)||pairs.length>16||typeof isProtected!=="function")
        return {sites,opcodes,cells,targets};
    const ok=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return -1;
        const slot=((p+4)&~3)+4*(h(p)&255);
        return ok(slot,4)?w(slot):-1;
    };
    const ret=p=>(p+4)|1,clear=(p,n)=>isProtected(p,n)===false;
    for(const {proof:p,movementRead:m} of pairs){
        if(p?.kind!=="offline-structure-only"||p.movement?.role!=="single-native-effect-action-then-terminal"||
            p.object?.id!==255||p.action?.states?.length!==2||
            !p.action.staticCallers?.spriteWrappers?.length||p.action.staticCallers.spriteWrappers.length>128||
            new Set(p.action.staticCallers.spriteWrappers).size!==p.action.staticCallers.spriteWrappers.length||
            m?.site!==p.task?.read||m.callback!==p.task.callback||m.source!==p.movement.start||
            m.action!==p.movement.action||m.actorArena!==p.object.arena||m.cursorBase!==p.task.cursorBase||
            !ext(m.actorArena,16*36)||!ext(m.cursorBase,64)||!ram(m.taskArena,640))continue;
        const native=p.action.states[0]-1,dispatcher=p.action.dispatcher,held=p.action.staticCallers.held;
        if(p.action.staticCallers.dispatcher!==dispatcher||bl(held+36)!==dispatcher||
            !eq(dispatcher,[0xb510,0x1c04])||!eq(dispatcher+6,[0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,
                0x0092,0x1812,0x6812,0x1c20])||!eq(bl(dispatcher+26),[0x4710])||
            !eq(held,[0xb570,0x1c04,0x1c0d,0x1c16])||!eq(held+32,[0x1c20,0x1c29])||
            !p.action.staticCallers.spriteWrappers.every(tag=>ok(tag-1,28)&&(tag&1)&&
                eq(tag-1,[0xb500,0x1c01,0x202e,0x5e0a,0x00d0,0x1880,0x0080])&&
                lit(tag+13,2)===m.actorArena&&bl(tag+19)===held&&eq(tag+23,[0xbc01,0x4700])))continue;
        const spriteSetter=bl(p.task.worker+102),spriteBase=lit(spriteSetter+64,2);
        if(!ext(spriteBase,68*64)||(spriteBase&3)||
            over(spriteBase,68*64,m.actorArena,16*36)||over(spriteBase,68*64,m.taskArena,640)||
            over(spriteBase,68*64,m.cursorBase,64)||
            !eq(spriteSetter+48,[0x2300,0x7725,0x7820,0x2140,0x4308,0x217f,0x4008,0x7020])||
            !eq(spriteSetter+66,[0x7921,0x0108,0x1840,0x0080,0x1880,0x8643,0x2000,0xbc30,0xbc02,0x4708]))continue;
        const manager=bl(native+18),arg=lit(native+4,1),copy=bl(native+12),add=bl(manager+12);
        if(!ext(arg,12)||(arg&3)||!eq(native,[0xb510,0x1c0c])||!eq(native+6,[0x1d0a,0x1c0b,0x3308])||
            !eq(native+16,[0x2000])||!eq(native+22,[0x2001,0x8660,0xbc10,0xbc02,0x4708])||
            !eq(copy,[0xb510,0x7a04,0x700c,0x7a41,0x7011,0x7a80,0x7018,0xbc10,0xbc01,0x4700])||
            !eq(add,[0xb510,0x0600,0x0e03,0x2200])||
            !eq(add+10,[0x1911,0x7808,0x28ff,0xd104,0x700b,0xe007])||
            !eq(add+28,[0x1c50,0x0600,0x0e02,0x2a1f,0xd9f1,0xbc10,0xbc01,0x4700])||
            !eq(manager,[0xb530,0xb082,0x1c04,0x0624,0x0e24,0x1c20])||
            !eq(manager+18,[0x00a4,0x1824,0x6820,0x9000,0xac01])||
            !eq(manager+30,[0x9800,0x7800,0x0080,0x1940,0x6802,0x4668,0x1c21])||
            !eq(bl(manager+44),[0x4710])||!eq(manager+48,[0x0600,0x2800,0xd1f3,0x9801,0xb002,0xbc30,0xbc02,0x4708]))continue;
        const select=lit(manager+16,0),cmd=lit(manager+28,5);
        if((select&3)||(cmd&3)||!ok(select,4)||!ok(cmd,4))continue;
        const program=w(select);
        if(!ok(program,6)||!clear(select,4)||over(program,6,select,4)||
            over(program,6,m.source,2)||over(select,4,m.source,2))continue;
        const callOp=b(program),endOp=b(program+5),callCell=cmd+4*callOp,endCell=cmd+4*endOp;
        if(!ok(callCell,4)||!ok(endCell,4)||callCell===endCell)continue;
        const call=w(callCell)-1,end=w(endCell)-1,tag=w(program+1);
        if(!(tag&1)||!ok(tag-1,2)||!(w(callCell)&1)||!(w(endCell)&1)||
            !eq(call,[0xb500,0x6802,0x3201,0x6002])||!eq(call+12,[0x2001,0xbc02,0x4708])||
            !eq(end,[0x2000,0x4770]))continue;
        const run=bl(call+8),word=bl(run+6);
        if(!eq(run,[0xb530,0x1c04,0x1c0d])||!eq(bl(run+10),[0x4700])||
            !eq(run+14,[0x6028,0x6820,0x3004,0x6020,0xbc30,0xbc01,0x4700])||
            !eq(word,[0x6802,0x7810,0x7851,0x0209,0x1840,0x7891,0x0409,0x1840,0x78d1,0x0609,0x1840,0x4770]))continue;
        const make=tag-1,template=lit(make+2,0),install=bl(make+36);
        if(!eq(make,[0xb500])||!ok(template,24)||(template&3)||!ok(bl(make+10),2)||
            !eq(make+4,[0x2100,0x2200,0x2353])||
            !eq(make+14,[0x0600,0x0e01,0x2940,0xd008,0x0108,0x1840,0x0080])||
            lit(make+28,1)!==spriteBase||!eq(make+30,[0x1840,0x2100,0x2200])||
            !eq(make+40,[0x2000,0xbc02,0x4708])||lit(install+36,4)!==arg||
            !eq(install+38,[0x6823,0x85c3,0x6863,0x8603,0x68a3,0x8643]))continue;
        const ranges=[[select,4],[program,6],[callCell,4],[endCell,4],[m.source,2]];
        if(ranges.some(([s,n],i)=>ranges.slice(0,i).some(([a,k])=>over(s,n,a,k))))continue;
        if(cells.length)return {sites:new Map(),opcodes:new Map(),cells:[],targets:new Set()};
        const q={site:manager+22,program,select,callOp,endOp,callCell,endCell,tag,
            commandTargets:[call|1,end|1],movement:m.source,action:m.action,actorArena:m.actorArena,
            spriteBase,taskArena:m.taskArena,cursorBase:m.cursorBase,taskCallback:m.callback,arg,
            initialLink:ret(manager+12),actionLink:ret(native+18),dispatcherLink:ret(dispatcher+26),
            heldLink:ret(held+36),wrapperLinks:p.action.staticCallers.spriteWrappers.map(t=>ret(t-1+20)),
            body:clear(program,6)&&clear(callCell,4)&&clear(endCell,4),manager,call,run,word};
        cells.push(q);
        for(const a of [...q.commandTargets,tag])targets.add(a);
        sites.set(q.site,"R[0]=NativeScriptMovementEffect.selector(g,R[4]);");opcodes.set(q.site,h(q.site));
        if(!q.body)continue;
        for(const [a,c] of [[manager+32,"R[0]=NativeScriptMovementEffect.opcode(g,R[0]);"],
            [manager+38,"R[2]=NativeScriptMovementEffect.handler(g,R[0]);"],
            ...[[2,0,0],[4,1,1],[10,1,2],[16,1,3]].map(([offset,r,i])=>
                [word+offset,"R["+r+"]=NativeScriptMovementEffect.operand(g,R[2],"+i+");"])]){
            sites.set(a,c);opcodes.set(a,h(a));
        }
    }
    return {sites,opcodes,cells,targets};
}

function source(cells){
    if(cells.length!==1)throw Error("exactly one effect movement scope");
    const q=cells[0],n=k=>hex(q[k]);
    const rules=[
        "package com.gba2apk.game;","final class NativeScriptMovementEffect {",
        "    private static boolean context(Game g,int delta){",
        "        int sp=g.R[13], m=sp+delta;",
        "        if((m&3)!=0||!((m>=0x02000000&&m<=0x02040000-52)||(m>=0x03000000&&m<=0x03008000-52)))return false;",
        "        if(g.copyStackWord(delta+16)!="+n("actionLink")+"||g.copyStackWord(delta+24)!="+n("dispatcherLink")+
            "||g.copyStackWord(delta+32)!="+n("heldLink")+")return false;",
        "        int wrapper=g.copyStackWord(delta+48);",
        "        switch(wrapper){" + q.wrapperLinks.map(v=>"case "+hex(v)+":").join("")+"break;default:return false;}",
        "        int a=g.copyStackWord(delta+20),s=g.copyStackWord(delta+8);",
        "        if(a!=g.copyStackWord(delta+28)||a<"+n("actorArena")+"||a>="+n("actorArena")+"+576||(a-"+n("actorArena")+")%36!=0)return false;",
        "        int id=(a-"+n("actorArena")+")/36, ix=g.copyStackWord(a+4-sp), status=g.copyStackWord(a+28-sp);",
        "        if(ix==-1||status==-1||(status&255)!="+q.action+"||s!="+n("spriteBase")+"+68*(ix&255)||(ix&255)>=64)return false;",
        "        int binding=g.copyStackWord(s+44-sp), phase=g.copyStackWord(s+48-sp);",
        "        if(binding==-1||phase==-1||(binding>>>16)!=id||(phase>>>16)!=0)return false;",
        "        int actor=-1,slot=-1, taskCount=0;",
        "        for(int i=0;i<16;i++){",
        "            int o="+n("actorArena")+"+36*i, flags=g.copyStackWord(o-sp);",
        "            if(flags==-1)return false;",
        "            if((flags&1)!=0){int t=g.copyStackWord(o+8-sp);if(t==-1)return false;if((t&255)==255){if(actor!=-1)return false;actor=i;}}",
        "            int t="+n("taskArena")+"+40*i, tFlags=g.copyStackWord(t+4-sp);",
        "            if(tFlags==-1)return false;",
        "            if((tFlags&255)==1&&g.copyStackWord(t-sp)=="+n("taskCallback")+"){slot=t;taskCount++;}",
        "        }",
        "        if(actor!=id||taskCount!=1)return false;",
        "        int mask=g.copyStackWord(slot+8-sp), count=0;",
        "        if(mask==-1)return false;",
        "        for(int i=0;i<16;i++){",
        "            int aSlot=slot+10+i, ids=g.copyStackWord((aSlot&~3)-sp);",
        "            if(ids==-1){if(!g.copyStackWordAvailable((aSlot&~3)-sp))return false;continue;}",
        "            if(((ids>>>((aSlot&3)*8))&255)==id&&(mask&(1<<i))==0&&g.copyStackWord("+n("cursorBase")+"+4*i-sp)=="+n("movement")+"+1)count++;",
        "        }",
        "        return count==1;",
        "    }",
        "    static int selector(Game g,int p){return p=="+n("select")+"&&g.R[0]=="+n("select")+"&&g.R[14]=="+n("initialLink")+
            "&&context(g,0)?g.readProvedCartWord(p,"+n("program")+"):g.rw(p);}"
    ];
    if(q.body){
        rules.push(
            "    static int opcode(Game g,int p){",
            "        if(g.copyStackWord(0)==p&&context(g,0)){if(p=="+n("program")+"&&g.R[14]=="+n("initialLink")+")return g.readProvedCartByte(p,"+
                q.callOp+");if(p=="+n("program")+"+5)return g.readProvedCartByte(p,"+q.endOp+");}",
            "        return g.rb(p);","    }",
            "    static int handler(Game g,int p){",
            "        if(g.R[5]=="+hex(q.callCell-4*q.callOp)+"&&context(g,0)){",
            "            int cursor=g.copyStackWord(0),lr=g.R[14];",
            "            if(cursor=="+n("program")+"&&p=="+n("callCell")+"&&lr=="+n("initialLink")+")return g.readProvedCartWord(p,"+
                hex(q.commandTargets[0])+");",
            "            if(cursor=="+n("program")+"+5&&p=="+n("endCell")+")return g.readProvedCartWord(p,"+
                hex(q.commandTargets[1])+");","        }","        return g.rw(p);","    }",
            "    static int operand(Game g,int base,int i){",
            "        int p=base+i;",
            "        if(base=="+n("program")+"+1&&i>=0&&i<4&&g.R[14]=="+hex((q.run+10)|1)+
                "&&g.copyStackWord(8)=="+hex((q.call+12)|1)+"&&g.copyStackWord(12)=="+hex((q.manager+48)|1)+
                "&&g.copyStackWord(16)==base&&context(g,16))return g.readProvedCartByte(p,("+n("tag")+">>>(8*i))&255);",
            "        return g.rb(p);","    }");
    }
    return rules.concat(["}",""]).join("\n");
}
function emit(dir,cells){if(cells.length)fs.writeFileSync(path.join(dir,"NativeScriptMovementEffect.java"),source(cells));}
module.exports={prepare,source,emit};
