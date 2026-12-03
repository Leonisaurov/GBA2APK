"use strict";
const assert=require("node:assert/strict"),{discover}=require("../script-message-tail"),ROM=0x08000000;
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
    for(const [i,p] of [[oMessage,message],[oWait,messageWait],[oDelay,delay],[oRelease,release]])w(base+4*i,ROM+p+1);
    r.set([oMessage,0,0,0,0,oWait,oDelay,0,0,oRelease,0xfe],parent);
    r[parent-10]=oDelay;h(parent-9,30+id);h(parent+7,72+id);w(parent+1,ROM+text);
    r.readUInt8=function(p){assert(p!==text&&p!==parent+10,"unowned payload read");return Buffer.prototype.readUInt8.call(this,p);};
    const row={direct:true,parent:ROM+parent,source:ROM+text,handler:ROM+message,runner:ROM+run,base:ROM+base,end:ROM+end,
        wait:{offset:ROM+parent+5,opcode:oWait,target:ROM+messageWait+1,yieldTarget:ROM+ready+1,busy},
        priorDelay:{kind:"wait-frames",offset:ROM+parent-10,opcode:oDelay,target:ROM+delay+1}};
    const [p]=discover(r,[row]);
    assert.deepEqual(discover(r,[row,{...row}]),[p]); // two map owners converge on the identical continuation
    assert(p);assert.equal(p.busy,busy);assert.equal(p.predecessor,ROM+parent+5);
    assert.equal(p.frontier,ROM+parent+10);
    assert.deepEqual(p.records.map(x=>x.kind),["wait-frames","release-all"]);
    assert.deepEqual(p.records.map(x=>x.operands),[[72+id],[]]);
    assert.deepEqual(p.targets,[ROM+delay+1,ROM+tick+1,ROM+release+1]);
    assert.deepEqual(discover(r,[{...row,direct:false}]),[]);
    assert.deepEqual(discover(r,[{...row,priorDelay:{...row.priorDelay,target:ROM+ready+1}}]),[]);
    assert.deepEqual(discover(r,[{...row,wait:{...row.wait,offset:row.wait.offset+1}}]),[]);
    for(const [at,val,n=2] of [
        [display+28,busy+1,4],[display+20,0x7021],[ready+16,busy+1,4],[messageWait+16,ROM+ready,4],
        [delay+28,timer+2,4],[tick+20,timer+2,4],[tick+6,0x3001],[cleanup+24,busy+1,4],
        [clearTask+12,0x2840],[find+36,0x2a10],[destroy+52,arena+40,4],[destroy+24,0x7111],
        [release+6,0x2001],[restore+2,0x1c01],[run+26,0x6870],[parent+1,ROM+release,4]
    ]){
        const bad=Buffer.from(r);
        if(n===4)bad.writeUInt32LE(val,at);else bad.writeUInt16LE(val,at);
        assert.deepEqual(discover(bad,[row]),[],"unexpected candidate for mutation "+at.toString(16));
    }
}
console.log("PASS two relocated direct-message tails, 38 negative controls, no movement or text payload reads");
