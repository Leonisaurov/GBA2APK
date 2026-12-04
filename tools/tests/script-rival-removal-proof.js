"use strict";
const assert=require("node:assert/strict"),{discover,emitGate}=require("../script-rival-removal-proof");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process");
const field=require("../script-starter-rival-release");
const R=0x08000000;
function fixture(d){
    const A=n=>R+d+n,rom=Buffer.alloc(0x6000);
    const b=(p,v)=>rom.writeUInt8(v,p-R),h=(p,v)=>rom.writeUInt16LE(v,p-R),w=(p,v)=>rom.writeUInt32LE(v,p-R);
    const hs=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,to)=>{const x=to-p-4;hs(p,0xf000|(x>>12&2047),0xf800|(x>>1&2047));};
    const lit=(p,r,k,to)=>{h(p,0x4800|r<<8|(k-((p+4)&~3))/4);w(k,to);};
    const [base,runner,offset,handler,half,getter,fn,actorResolver,role,flagByActor,flagSet,flagPtr,
        del,varPtr,stateFn,objects,events,setVar]=[0x220,0x800,0xa00,0x1100,0x1200,0x1300,0x1400,0x1500,0x1580,0x1600,0x1700,0x1800,
            0x1900,0x1a00,0x1b00,0x2000,0x2100,0x2200].map(A);
    const ctx=0x03007500,save=0x03001200+d,arena=0x02004000+d,mode=0x03001000+d,scheduler=mode+2,live=0x02003200+d;
    const end=base+512,frame={base,end,runner},start=offset+10,vid=0x4004,sv=0x4003,flag=0x29,actor=7,rival=8;
    function rec(p,op,fn,kind,params,operands){
        const target=fn|1;b(p,op);w(base+4*op,target);let at=p+1;
        params.forEach((n,i)=>{(n===1?b:n===2?h:w)(at,operands[i]);at+=n;});
        return {offset:p,opcode:op,target,kind,params,operands};
    }
    const old=rec(A(0xb00),21,handler,"remove-lifecycle-live-object",[2],[3]),
        pre=rec(A(0xb20),21,handler,"remove-selected-starter-object",[2],[0x800f]),
        remove=rec(start,21,handler,"remove-rival-starter-object",[2],[vid]),
        zero=rec(offset,22,stateFn,"save-replace-lifecycle-state",[1],[0]),
        replace=rec(start+3,22,stateFn,"save-replace-lifecycle-state",[1],[3]);
    const group=4,number=3,native={save,arena,actorStride:36,objectCount:4,templateOffset:0x11c0,overrideMetaOffset:0x32a0,overrideMagic:0x33};
    b(events,4);w(events+4,objects);
    const rows=[5,actor,6].map((id,i)=>{
        const root=A(0xc00+0x20*i),row=objects+24*i,localFlag=flag+i-1;
        b(row,id);w(row+16,root);h(row+20,localFlag);
        const r=[null,null,null,rec(root,23,setVar,"var",[2,2],[0x4002,i+1]),
            rec(root+5,23,setVar,"var",[2,2],[sv,2]),rec(root+10,23,setVar,"var",[2,2],[vid,actor])];
        return {root,row,frontier:root+15,localId:id,records:r};
    });
    const choice={...frame,kind:"offline-object-choice-proof",group,number,events,native,rows},custody={kind:"starter-post-remove-custody",
        remove:{...frame,choice,records:[pre],half},row:rows[0],selector:1,mode,scheduler,flag:flag-1};
    const buffer=rec(start+5,24,A(0x2300),"buffer-rival-starter-species",[1,2],[0,sv]),
        bufferPeer=rec(A(0xe80),24,A(0x2300),"buffer-starter-species",[1,2],[0,0x4002]),
        message=rec(start+9,25,A(0x2400),"message",[4],[A(0x2940)]),
        messagePeer=rec(A(0xe84),25,A(0x2400),"message",[4],[A(0x2960)]),
        wait=rec(start+14,26,A(0x2500),"message-wait",[],[]),
        waitPeer=rec(A(0xe89),26,A(0x2500),"message-wait",[],[]),nativeYield={tag:A(0x2600)|1,width:26};
    wait.nativeYield=waitPeer.nativeYield=nativeYield;
    const reward={give:{...frame,kind:"starter-give-native",choice,prior:{custody}},half,
        buffer:bufferPeer,records:[null,bufferPeer,messagePeer,waitPeer]},
        approach={...frame,kind:"starter-rival-approach",reward,id:rival,selector:0x4001,frontier:offset,
            branches:[{selector:1,selection:rows[0]}],streams:[{object:{id:rival,arena,resolver:role}}]};
    const dialogue={...frame,kind:"starter-rival-dialogue",offset,reward,approach,remove,intro:{continuation:start},
        records:[zero,null,null,remove,replace,buffer,message,wait],stateRead:{at:stateFn+10,reg:2,src:1},
        frontier:start+15,direct:{offset:message.offset,cursor:wait.offset,source:message.operands[0]},
        directText:{source:message.operands[0],end:A(0x2946),width:6,placeholders:[6,2]},
        buffer,alternatives:[{selector:1,object:actor,row:rows[1],species:2,hideFlag:flag}]};
    h(handler,0xb500);bl(handler+2,half);hs(handler+6,0x0400,0x0c00);bl(handler+10,getter);hs(handler+14,0x0600,0x0e00);
    lit(handler+18,1,handler+44,save);hs(handler+20,0x680a,0x7951,0x7912);bl(handler+26,fn);
    hs(handler+30,0x2000,0xbc02,0x4708);
    hs(getter,0xb510,0x0400,0x0c04,0x1c20);bl(getter+8,varPtr);hs(getter+12,0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708);
    bl(setVar+12,varPtr);
    hs(fn,0xb500,0xb081,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x466b);
    bl(fn+18,actorResolver);hs(fn+22,0x0600,0x2800,0xd110,0x4668,0x7800);bl(fn+32,flagByActor);
    hs(fn+36,0x0400,0x0c00);bl(fn+40,flagSet);hs(fn+44,0x4668,0x7801,0x00c8,0x1840,0x0080);
    lit(fn+54,1,fn+80,arena);h(fn+56,0x1840);bl(fn+58,del);hs(fn+62,0xb001,0xbc01,0x4700);
    hs(actorResolver,0xb510,0x1c1c,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12);bl(actorResolver+16,role);
    hs(actorResolver+20,0x7020,0x0600,0x0e00,0x2810,0xd001,0x2000,0xe000,0x2001,0xbc10,0xbc02,0x4708);
    hs(flagByActor,0xb500,0x0600,0x0e00);lit(flagByActor+6,1,flagByActor+40,arena);
    hs(flagByActor+8,0x00c2,0x1812,0x0092,0x1852,0x7a10,0x7a51,0x7a92);bl(flagByActor+22,role);
    hs(flagByActor+26,0x0400,0x0c00,0xbc02,0x4708);
    hs(del,0xb500,0x7802,0x2102,0x4249,0x4011,0x7001);bl(del+12,role);hs(del+16,0xbc01,0x4700);
    hs(flagSet,0xb510,0x0400,0x0c04,0x1c20);bl(flagSet+8,flagPtr);
    hs(flagSet+12,0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4301,0x7011,0x2000,0xbc10,0xbc02,0x4708);
    hs(flagPtr,0xb570,0x0405,0x0c2c,0x1c26,0x2c00,0xd101,0x2000);lit(flagPtr+16,0,flagPtr+60,0x3fff);
    hs(flagPtr+18,0x4284,0xd842);lit(flagPtr+22,0,flagPtr+64,mode);hs(flagPtr+24,0x7800,0x2801,0xd008,0x2801);
    const f=flagPtr+80;
    h(flagPtr+32,0xdd00|((f-flagPtr-36)/2));lit(f,0,f+20,save);hs(f+2,0x08f1,0x2377,0x015b,0x18c9,0x6800);
    hs(varPtr,0xb570,0x0400,0x0c04,0x1c26);lit(varPtr+8,0,varPtr+20,0x3fff);hs(varPtr+10,0x4284,0xd804,0x2000);
    hs(varPtr+24,0x0420,0x2800,0xdb4c);lit(varPtr+30,0,varPtr+60,mode);hs(varPtr+32,0x7800,0x2801,0xd006,0x2801);
    const v=varPtr+86;
    h(varPtr+40,0xdd00|((v-varPtr-44)/2));lit(v,0,varPtr+116,save);h(v+2,0x0071);lit(v+4,2,varPtr+120,0xffff9000);
    hs(v+6,0x1889,0x6800,0x1840);
    lit(stateFn,2,stateFn+32,live+2);lit(stateFn+2,3,stateFn+36,live);
    hs(stateFn+4,0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770);
    return {rom,h,b,w,start,rows,flagSet,varPtr,fn,stateFn,del,opts:{dialogue,custody,context:{...frame,mode:scheduler,ctx},placement:{...frame,half,records:[old]}}};
}
for(const d of [0,0x444]){
    const f=fixture(d),prove=(o=f.opts,fence)=>discover(f.rom,o,fence),q=prove();
    assert.ok(q);assert.equal(q.actor,7);assert.equal(q.stateRead.cursor,q.offset+4);assert.equal(q.objectOffset,4104);
    assert.equal(prove(f.opts,()=>true),null);
    assert.equal(prove({...f.opts,context:{...f.opts.context,mode:0}}),null);
    for(const [a,v] of [[f.start+1,0x800f],[f.flagSet+28,0x4388],[f.del+8,0x4301],
        [f.varPtr+28,0xdb4d],[f.stateFn+10,0x7809],[f.rows[0].root+13,6],[f.rows[1].row+20,77],[f.fn+24,0xd113]]){
        const old=f.rom.readUInt16LE(a-R);f.h(a,v);assert.ok(prove()===null,(a-R).toString(16));f.h(a,old);
    }
    assert.equal(emitGate(q,"unbounded",()=>""),null);
    assert.equal(emitGate(q,"remove",null),null);
    assert.equal(q.followup.buffer.lo,q.frontier);assert.equal(q.followup.buffer.hi,q.frontier+3);
    assert.equal(q.followup.message.lo,q.frontier+4);assert.equal(q.followup.message.hi,q.frontier+9);
    assert.deepEqual(q.followup.buffer.records,[f.opts.dialogue.buffer]);
    assert.deepEqual(q.followup.message.records,f.opts.dialogue.records.slice(6));
    const noBuffer=prove(f.opts,(p,n)=>p===q.frontier&&n===4);
    assert.ok(noBuffer);assert.equal(emitGate(noBuffer,"buffer",()=>""),null);assert.equal(emitGate(noBuffer,"message",()=>""),null);
    assert.ok(emitGate(noBuffer,"state",()=>""));
    const noMessage=prove(f.opts,(p,n)=>p===q.frontier+4&&n===6);
    assert.ok(noMessage);assert.ok(emitGate(noMessage,"buffer",()=>""));assert.equal(emitGate(noMessage,"message",()=>""),null);
    for(const [p,bad] of [[q.frontier+1,1],[q.frontier+5,0x55],[q.frontier+9,25]]){
        const old=f.rom.readUInt8(p-R);f.b(p,bad);
        const refused=prove();assert.ok(refused);assert.equal(emitGate(refused,"message",()=>""),null);
        assert.equal(!!emitGate(refused,"buffer",()=>""),p!==q.frontier+1);f.b(p,old);
    }
    const mutated=prove({...f.opts,dialogue:{...f.opts.dialogue,direct:{...f.opts.dialogue.direct,cursor:q.frontier+8}}});
    assert.ok(mutated);assert.equal(emitGate(mutated,"message",()=>""),null);
    assert.equal(emitGate({...q,followup:{...q.followup,message:{...q.followup.message,hi:q.frontier+10}}},"message",()=>""),null);
    const fanAt=q.followup.message.hi+1,song=258,extension={kind:"rival-fanfare-reuse",removal:q,ctx:q.ctx,base:q.base,end:q.end,runner:q.runner,
        offset:fanAt,frontier:fanAt+4,heldCursor:fanAt+3,first:{song},
        records:[{offset:fanAt,kind:"play-starter-fanfare",params:[2],operands:[song]},
            {offset:fanAt+3,kind:"wait-starter-fanfare",params:[],operands:[]}]};
    assert.equal(emitGate(q,"fanfare",()=>""),null);
    assert.equal(emitGate(q,"fanfare",()=>"",{...extension,heldCursor:fanAt+4}),null);
    assert.equal(emitGate(q,"fanfare",()=>"",{...extension,removal:{...q}}),null);
    const at=extension.frontier,records=[0,5,8,14,15].map(i=>({offset:at+i})),
        flag={id:0x83e,offset:q.flagOffset-(q.flag>>>3)+(0x83e>>>3),mask:64,mode:q.mode,save:q.n.save,requiredClear:0},
        conditionRead={site:0x08022000+d,cursor:at+14,bank:0x08023003+d,zero:0,one:1,reg:0,src:0,
            lr:0x08022001+d,runnerReturn:(q.runner+110)|1},
        taken={offset:at+16,frontier:at+22,resume:at+14,variable:0x4070,value:1,records:[
            {offset:at+16,kind:"var",params:[2,2],operands:[0x4070,1]},
            {offset:at+21,kind:"return",params:[],operands:[]}]},
        release={kind:"starter-rival-field-release",fanfare:extension,removal:q,dialogue:q.dialogue,
            ctx:q.ctx,base:q.base,end:q.end,runner:q.runner,offset:at,frontier:at+16,excludedBranch:at+16,
            records,flag,conditionRead,taken};
    assert.equal(field.emitGate({...release,flag:{...flag,offset:flag.offset+1}},()=>""),null);
    assert.equal(field.emitGate({...release,flag:{...flag,requiredClear:1}},()=>""),null);
    assert.equal(field.emitGate({...release,fanfare:{...extension,removal:{...q}}},()=>""),null);
    assert.equal(field.emitGate({...release,ctx:q.ctx+4},()=>""),null);
    assert.equal(field.conditionSite({...release,conditionRead:{...conditionRead,cursor:at+15}},"true"),null);
    assert.equal(field.emitGate({...release,taken:{...taken,resume:taken.resume+1}},()=>"","set"),null);
    assert.equal(field.emitGate({...release,taken:{...taken,frontier:taken.frontier+1}},()=>"","set"),null);
    assert.equal(field.emitGate({...release,taken:null},()=>"","set"),null);
    assert.equal(field.conditionSite({...release,taken:null},"true","true"),null);
    const award=n=>`static boolean ${n}(Game g){return g.award;}`,dir=fs.mkdtempSync(path.join(os.tmpdir(),"rival-remove-java-"));
    try{
        const file=path.join(dir,"Check.java"),sp=0x03007400,s=0x02010000,arr=q.n.arena,tmp=s+q.n.templateOffset;
        fs.writeFileSync(file,[
            "import java.util.*;class Check {",
            `static class Game{int[] R=new int[16];boolean award=true;Map<Integer,Integer> m=new HashMap<>();Game(){R[13]=${sp};}`,
            "int copyStackWord(int o){return m.getOrDefault(R[13]+o,-1);}boolean copyStackWordAvailable(int o){return m.containsKey(R[13]+o);}",
            "int rb(int a){return m.getOrDefault(a,0);}int rh(int a){return rb(a);}void p(int a,int v){m.put(a,v);}int readProvedCartByte(int a,int b){return b;}}",
            emitGate(q,"remove",award)("pre"),emitGate(q,"state",award)("post"),
            emitGate(q,"buffer",award)("buf"),emitGate(q,"message",award)("msg"),emitGate(q,"fanfare",award,extension)("fan"),
            field.emitGate(release,award)("release"),field.emitGate(release,award,"set")("releaseSet"),
            `static int cond(Game g){int[] R=g.R;${field.conditionSite(release,"release(g)","releaseSet(g)")}return R[0];}`,
            "static void req(boolean b){if(!b)throw new AssertionError();}",
            "public static void main(String[] args){Game g=new Game();",
            `g.p(${q.ctx},256);g.p(${q.ctx+8},${q.offset});g.p(${q.ctx+92},${q.base});g.p(${q.ctx+96},${q.end});`,
            `g.p(${q.n.save},${s});g.p(${s+q.n.overrideMetaOffset},0);g.p(${s+q.objectOffset},${q.actor});g.p(${s+q.speciesOffset},${q.species});`,
            `g.p(${s+(q.speciesOffset&~3)},0);g.p(${s+(q.flagOffset&~3)},0);g.p(${s+q.flagOffset},0);`,
            ...[0,1,2,3].map(i=>`g.p(${tmp+24*i},0);`),
            `g.p(${tmp},${q.actor});g.p(${tmp+16},${q.row.root});g.p(${tmp+20},${q.flag});`,
            ...Array.from({length:16},(_,i)=>`g.p(${arr+36*i},0);`),
            `g.p(${arr},1);g.p(${arr+8},${q.rivalTag});g.p(${arr+36},1);g.p(${arr+44},${q.tag});`,
            "req(pre(g));req(!post(g));",
            `g.p(${arr+72},1);g.p(${arr+80},${q.tag});req(!pre(g));g.p(${arr+72},0);`,
            `g.p(${s+q.objectOffset},${q.actor-1});req(!pre(g));g.p(${s+q.objectOffset},${q.actor});`,
            `g.p(${s+q.flagOffset},${q.flagMask});g.p(${q.ctx+8},${q.stateRead.cursor});req(!post(g));`,
            `g.p(${arr+36},0);req(post(g));g.p(${s+q.flagOffset},0);req(!post(g));`,
            `g.p(${s+q.flagOffset},${q.flagMask});g.p(${q.ctx+8},${q.frontier});req(!post(g));g.p(${q.ctx+8},${q.stateRead.cursor});`,
            `g.p(${q.ctx},257);req(!post(g));g.p(${q.ctx},256);g.p(${arr},0);req(!post(g));g.p(${arr},1);`,
            `g.p(${s+q.n.overrideMetaOffset},${q.overrideTag|0});req(!post(g));g.p(${s+q.n.overrideMetaOffset},0);`,
            `g.p(${q.ctx+8},${q.frontier});req(buf(g)&&!msg(g)&&!post(g));`,
            `g.p(${q.ctx+8},${q.frontier+3});req(buf(g)&&!msg(g));`,
            `g.p(${q.ctx+8},${q.frontier+4});req(!buf(g)&&msg(g));`,
            `g.p(${q.ctx+8},${q.frontier+9});req(msg(g)&&!buf(g));`,
            `g.p(${q.ctx+8},${q.frontier+9});req(!fan(g));`,
            `g.p(${q.ctx+8},${fanAt});req(!msg(g)&&!buf(g)&&fan(g));`,
            `g.p(${q.ctx+8},${fanAt+3});req(fan(g));g.p(${q.ctx},512);req(!fan(g));g.p(${q.ctx},256);`,
            `g.p(${arr+36},1);req(!fan(g));g.p(${arr+36},0);`,
            `g.p(${q.ctx+8},${fanAt+4});req(!fan(g));`,
            `g.p(${q.ctx+8},${q.frontier+9});g.p(${q.ctx},512);req(!msg(g));g.p(${q.ctx},256);`,
            `g.p(${s+q.flagOffset},0);req(!msg(g));g.p(${s+q.flagOffset},${q.flagMask});`,
            `g.p(${arr+36},1);req(!msg(g));g.p(${arr+36},0);`,
            `g.p(${s+q.speciesOffset},${q.species+1});req(!msg(g));g.p(${s+q.speciesOffset},${q.species});`,
            `g.p(${arr},0);req(!msg(g));g.p(${arr},1);`,
            `g.p(${q.ctx+8},${at});req(!release(g));g.p(${s+(flag.offset&~3)},0);req(release(g));`,
            `g.p(${s+flag.offset},${flag.mask});req(!release(g));g.p(${s+flag.offset},0);req(release(g));`,
            `g.p(${q.ctx+8},${at+15});req(release(g));g.p(${q.ctx+8},${at+16});req(!release(g));`,
            `g.p(${q.ctx+8},${at+14});g.p(${q.ctx},257);req(!release(g));g.p(${q.ctx},256);`,
            `g.p(${arr},0);req(!release(g));g.p(${arr},1);g.p(${arr+36},1);req(!release(g));g.p(${arr+36},0);`,
            `int[] r=g.R;r[2]=${release.excludedBranch};r[3]=0;r[4]=1;r[5]=${q.ctx};r[14]=${conditionRead.lr};g.p(${sp+8},${conditionRead.runnerReturn});g.p(${conditionRead.bank},77);`,
            `r[0]=${conditionRead.bank};req(cond(g)==0);`,
            `for(int i:new int[]{2,3,4,5,14}){int old=r[i];r[i]=old+1;r[0]=${conditionRead.bank};req(cond(g)==77);r[i]=old;}`,
            `g.p(${q.ctx},256|(1<<16));r[0]=${conditionRead.bank};req(cond(g)==77);g.p(${q.ctx},256);`,
            `g.p(${q.ctx+8},${at+15});r[0]=${conditionRead.bank};req(cond(g)==77);g.p(${q.ctx+8},${at+14});`,
            `g.p(${s+flag.offset},${flag.mask});r[0]=${conditionRead.bank};req(cond(g)==77);g.p(${s+flag.offset},0);`,
            `g.p(${s+flag.offset},${flag.mask});g.p(${q.ctx+8},${at});req(releaseSet(g)&&!release(g));`,
            `g.p(${q.ctx+8},${taken.offset});req(!releaseSet(g));g.p(${q.ctx},257);req(!releaseSet(g));`,
            `g.p(${q.ctx+12},${taken.resume});req(releaseSet(g)&&!release(g));`,
            `g.p(${q.ctx+12},${taken.resume+1});req(!releaseSet(g));g.p(${q.ctx+12},${taken.resume});`,
            `g.p(${q.ctx+8},${taken.frontier-1});req(releaseSet(g));g.p(${q.ctx+8},${taken.frontier});req(!releaseSet(g));`,
            `g.p(${q.ctx+8},${taken.resume});g.p(${q.ctx},256|(1<<16));req(releaseSet(g));r[3]=1;`,
            `g.p(${conditionRead.bank+1},88);r[0]=${conditionRead.bank+1};req(cond(g)==1);`,
            `r[0]=${conditionRead.bank};req(cond(g)==77);r[0]=${conditionRead.bank+1};r[3]=0;req(cond(g)==88);r[3]=1;`,
            `g.p(${s+flag.offset},0);r[0]=${conditionRead.bank+1};req(cond(g)==88);g.p(${s+flag.offset},${flag.mask});`,
            `g.p(${q.ctx},256);r[0]=${conditionRead.bank+1};req(cond(g)==88);`,
            `g.award=false;req(!releaseSet(g));g.award=true;`,
            `g.award=false;req(!release(g));g.award=true;`,
            "g.award=false;req(!pre(g)&&!post(g)&&!buf(g)&&!msg(g));}}"
        ].join("\n"));
        const result=spawnSync("java",[file],{encoding:"utf8"});assert.equal(result.status,0,result.stderr||String(result.error||""));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("rival REMOVEOBJECT, C7, buffer and direct text: two relocated structural and JVM witness sets");

console.log("PASS both original live flag paths, exact nested caller, condition-byte distinction and fallback");
