"use strict";
const assert=require("node:assert/strict"),{discover}=require("../script-compact-close"),ROM=0x08000000;
for(let id=0;id<2;id++){
    const r=Buffer.alloc(0x4000),delta=id*0x820,run=0x260+delta,half=run+132,word=run+160,bx0=run+216,bx1=run+220,
        message=run+224,display=run+264,messageWait=run+312,ready=run+340,delay=run+384,tick=run+424,release=run+472,
        cleanup=run+500,clearTask=run+536,restore=run+574,find=run+600,destroy=run+668,task=run+728,
        base=run+768,end=base+(44+id)*4,parent=0x2402+delta,text=parent+128,
        arena=0x03002000+id*0x900,busy=0x02000518+id*0x190,timer=busy+20,
        [oMessage,oWait,oDelay,oRelease]=[13+id,19+id,24+id,33+id],
        h=(p,v)=>r.writeUInt16LE(v,p),w=(p,v)=>r.writeUInt32LE(v>>>0,p),
        ops=(p,...z)=>z.forEach((v,i)=>h(p+2*i,v)),
        bl=(p,q)=>{const d=q-p-4;ops(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        lit=(p,j,q,v)=>{h(p,0x4800|j<<8|((q-((p+4)&~3))>>2));w(q,v);};
    ops(run-16,0x2202,0x7042,0x6041,0x4770);
    ops(run,0xb510,0x1c04,0x7860,0x2801,0xd019);
    ops(run+12,0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d);
    bl(run+30,bx0);ops(run+34,0x0600,0x0e00,0x2801,0xd125,0x7060);
    ops(run+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    bl(run+106,bx1);ops(bx0,0x4700);ops(bx1,0x4708);
    ops(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    ops(word,0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
        0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708);
    ops(message,0xb510,0x1c04);bl(message+4,word);ops(message+8,0x2800,0xd100,0x6e60);
    bl(message+14,display);ops(message+18,0x2000,0xbc10,0xbc02,0x4708);
    ops(display,0xb510,0x1c01);lit(display+4,4,display+28,busy);
    ops(display+6,0x7820,0x2800,0xd109,0x1c08);bl(display+14,bx1);
    ops(display+18,0x2002,0x7020,0x2001,0xe003);ops(display+32,0x2000,0xbc10,0xbc02,0x4708);
    h(messageWait,0xb500);lit(messageWait+2,1,messageWait+16,ROM+ready+1);
    bl(messageWait+4,run-16);ops(messageWait+8,0x2001,0xbc02,0x4708);
    h(ready,0xb500);lit(ready+2,0,ready+16,busy);ops(ready+4,0x7800,0x2800,0xd004,0x2000,0xe003,0);
    ops(ready+20,0x2001,0xbc02,0x4708);
    ops(delay,0xb510,0x1c04);bl(delay+4,half);lit(delay+8,1,delay+28,timer);h(delay+10,0x8008);
    lit(delay+12,1,delay+32,ROM+tick+1);h(delay+14,0x1c20);bl(delay+16,run-16);
    ops(delay+20,0x2001,0xbc10,0xbc02,0x4708);
    h(tick,0xb500);lit(tick+2,1,tick+20,timer);ops(tick+4,0x8808,0x3801,0x8008,0x0400,0x2800,0xd003,0x2000,0xe002);
    ops(tick+24,0x2001,0xbc02,0x4708);
    h(release,0xb500);bl(release+2,cleanup);ops(release+6,0x2000,0xbc02,0x4708);
    h(cleanup,0xb500);bl(cleanup+2,clearTask);ops(cleanup+6,0x2000,0x2101);bl(cleanup+10,restore);
    lit(cleanup+14,1,cleanup+24,busy);ops(cleanup+16,0x2000,0x7008,0xbc01,0x4700);
    h(clearTask,0xb500);lit(clearTask+2,0,clearTask+24,ROM+task+1);bl(clearTask+4,find);
    ops(clearTask+8,0x0600,0x0e00,0x28ff,0xd001);bl(clearTask+16,destroy);ops(clearTask+20,0xbc01,0x4700);
    ops(restore,0xb530,0x1c0c,0x0600,0x0e05,0x0624,0x0e24);
    ops(find,0xb500,0x1c03,0x2200);lit(find+6,1,find+28,arena);
    ops(find+8,0x7908,0x2801,0xd108,0x6808,0x4298,0xd105,0x0610,0x0e00,0xe007);
    ops(find+32,0x3128,0x3201,0x2a0f,0xddef,0x20ff,0xbc02,0x4708);
    ops(destroy,0xb510,0x0600,0x0e00);lit(destroy+6,4,destroy+52,arena);
    ops(destroy+8,0x0081,0x1809,0x00c9,0x190a,0x7910,0x2800,0xd029,0x2000,0x7110);
    h(task,0x4770);
    const child=parent+32,cart=parent+64,from=parent-3,offset=parent+8;
    const opsToHandlers=[[4,find],[7,cleanup],[oMessage,message],[oWait,messageWait],[8,ready],[9,bx1],[oRelease,release],[oDelay,delay]];
    for(const [i,p] of opsToHandlers)w(base+4*i,ROM+p+1);
    r.set([4,0,0,0,0,0,7,2,oRelease,oDelay,0,0,0xf2],parent);
    w(parent+2,ROM+text);w(cart,ROM+child);r.set([oMessage,0,0,0,0,oWait,8,9],child);
    r[from]=oDelay;h(from+1,15+id);h(offset+2,60+id);
    const records=[0,6,child-parent,child-parent+5,child-parent+6,child-parent+7].map((d,i)=>{
        const opcode=r[parent+d],tk=opsToHandlers.find(x=>x[0]===opcode);
        return {offset:ROM+parent+d,opcode,target:ROM+tk[1]+1,kind:["literal-word","standard","message","message-wait","button-wait","return"][i]};
    });
    records[3].nativeYield={tag:ROM+ready+1,width:26};
    const shared={base:ROM+base,end:ROM+end,runner:ROM+run};
    const compact={...shared,parent:ROM+parent,child:ROM+child,cart:ROM+cart,source:ROM+text,
        continuation:ROM+offset,childCursor:ROM+child+5,buttonReturnCursor:ROM+child+7,messageHandler:ROM+message,records};
    const wait={...shared,offset:ROM+from,frontier:ROM+parent,half:ROM+half,targets:[ROM+delay+1,ROM+tick+1],
        records:[{kind:"wait-frames",offset:ROM+from,opcode:oDelay,target:ROM+delay+1}]};
    const opts={compact,wait};
    r.readUInt8=function(p){assert(p!==text&&p!==offset+4,"read beyond proved prefix");return Buffer.prototype.readUInt8.call(this,p);};
    const p=discover(r,opts);
    assert(p);assert.equal(p.frontier,ROM+offset+4);
    assert.deepEqual(p.records.map(x=>x.kind),["close-message","wait-frames"]);
    assert.deepEqual(p.records.map(x=>x.operands),[[],[60+id]]);
    assert.deepEqual(p.targets,[ROM+release+1,ROM+delay+1,ROM+tick+1]);
    for(const [at,v,n=2] of [[cleanup+24,busy+1,4],[ready+16,busy+1,4],[display+28,busy+1,4],
        [clearTask+12,0x2840],[find+36,0x2a10],[destroy+52,arena+40,4],[destroy+24,0x7111],
        [release+6,0x2001],[restore+2,0x1c01],[delay+32,ROM+ready+1,4],[tick+20,timer+2,4],
        [cart,ROM+child+1,4],[offset+1,7,1],[offset,255,1],[parent-3,255,1],
        [base+4*oWait,ROM+destroy+1,4],[child+7,0xff,1]]){
        const q=Buffer.from(r);q.writeUIntLE(v,at,n);assert.equal(discover(q,opts),null);
    }
    assert.equal(discover(r,{...opts,compact:{...compact,continuation:ROM+offset+1}}),null);
    assert.equal(discover(r,{...opts,wait:{...wait,frontier:ROM+parent+1}}),null);
    const music=Buffer.from(r),priorWait=parent-24,prior=parent-4,setOp=10,resumeOp=11;
    music[priorWait]=oDelay;music.writeUInt16LE(30,priorWait+1);
    music.set([setOp,0,0,resumeOp],prior);
    music.writeUInt32LE(ROM+cleanup+1,base+4*setOp);
    music.writeUInt32LE(ROM+clearTask+1,base+4*resumeOp);
    music.readUInt8=function(p){assert(p!==text&&p!==offset+4,"read beyond proved prefix");return Buffer.prototype.readUInt8.call(this,p);};
    const timing={...wait,offset:ROM+priorWait,frontier:ROM+priorWait+3,records:[{...wait.records[0],offset:ROM+priorWait}]};
    const set={offset:ROM+prior,opcode:setOp,target:ROM+cleanup+1,kind:"set-map-music-override",params:[2],operands:[0]},
        resume={offset:ROM+prior+3,opcode:resumeOp,target:ROM+clearTask+1,kind:"resume-native-map-music",params:[],operands:[]};
    const after={...shared,frontier:ROM+parent,records:[set,resume]};
    assert.deepEqual(discover(music,{compact,wait:timing,after}),p);
    assert.equal(discover(music,{compact,wait:timing}),null);
    for(const bad of [{...after,frontier:after.frontier+1},{...after,runner:after.runner+2},
        {...after,records:[{...set,operands:[1]},resume]},{...after,records:[set,{...resume,target:resume.target+2}]},
        {...after,records:[set,{...resume,kind:"opaque"}]},{...after,records:[set,{...resume,offset:resume.offset+1}]}]){
        assert.equal(discover(music,{compact,wait:timing,after:bad}),null);
    }
}
console.log("PASS two relocated compact close and timed waits, 50 negative controls, independently timed after music, ordinary frontier retained");
