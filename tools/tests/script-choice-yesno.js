"use strict";
const t=require("node:assert/strict"),{discover}=require("../script-choice-yesno"),B=0x08000000;
function fixture(z){
    const r=Buffer.alloc(0x2400),at=p=>B+z+p,H=(p,...v)=>v.forEach((x,i)=>r.writeUInt16LE(x,z+p+2*i)),
        W=(p,x)=>r.writeUInt32LE(x,z+p),V=(p,...v)=>v.forEach((x,i)=>r.writeUInt8(x,z+p+i)),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        lit=(p,j,q,v)=>{H(p,0x4800|j<<8|((q-((p+4)&~3))/4));W(q,v);};
    const runner=0x180,base=0x400,root=0x610,child=0x680,cart=0x700,slot=3,txt=0x740,
        load=0x800,std=0x840,msg=0x880,ready=0x8c0,yieldReady=0x8e0,menu=0x910,ret=0x960,
        open=0xa00,task=0xa80,stop=0xb00,resume=0xb20,lock=0xb40,helper=0xb60,
        scheduler=0x03000120+z,global=0x03003000+z,arena=0x02004000+z,result=0x02003100+z,
        ops=z?[11,12,13,14,15,16]:[37,38,39,40,41,42];
    H(runner+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    L(runner+106,0x220);H(0x220,0x4708);
    ops.forEach((x,i)=>W(base+4*x,at([load,std,msg,ready,menu,ret][i])+1));
    V(root,ops[0],0);W(root+2,at(txt));V(root+6,ops[1],slot,0xaa);
    W(cart,at(child));V(child,ops[2],0,0,0,0,ops[3],ops[4],20,8,ops[5],0xff);
    H(menu,0xb500,0x6882,0x7813,0x3201,0x6082,0x7811,0x3201,0x6082,0x1c18);
    L(menu+18,open);H(menu+22,0x0600,0x0e00,0x2801,0xd001,0x2000,0xe002);L(menu+34,stop);
    H(menu+38,0x2001,0xbc02,0x4708);
    lit(stop,1,stop+8,scheduler);H(stop+2,0x2001,0x7008,0x4770);
    H(open,0xb510);lit(open+2,4,open+24,at(task)+1);H(open+4,0x1c20);L(open+6,helper);
    H(open+10,0x0600,0x0e00,0x2801,0xd104,0x2000,0xe012,0);
    lit(open+28,1,open+68,result);H(open+30,0x20ff,0x8008);lit(open+34,0,open+72,at(helper)+1);
    L(open+36,helper);H(open+40,0x0600,0x2800,0xd105);L(open+46,helper);
    H(open+50,0x1c20,0x2150);L(open+54,helper);H(open+58,0x2001,0xbc10,0xbc02,0x4708);
    H(task,0xb510,0x0600,0x0e04);lit(task+6,1,task+32,arena);
    H(task+8,0x00a0,0x1900,0x00c0,0x1841,0x898a,0x230c,0x5ec8,0x2804,0xdc04,0x1c50,0x8188,0xe023);
    L(task+36,helper);
    H(task+40,0x0600,0x1601,0x2001,0x4240,0x4281,0xd009,0x4281,0xdc03,0x3801,0x4281,
        0xd014,0xe00e,0x2900,0xd009,0x2901,0xd10a,0x2005);
    L(task+74,helper);lit(task+78,1,task+84,result);H(task+80,0x2000,0xe003);
    lit(task+88,1,task+112,result);H(task+90,0x2001,0x8008,0x1c20);L(task+96,helper);
    L(task+100,resume);H(task+104,0xbc10,0xbc01,0x4700);
    H(resume,0xb500);lit(resume+2,1,resume+20,scheduler);H(resume+4,0x2000,0x7008);L(resume+8,lock);H(resume+12,0xbc01,0x4700);
    lit(lock,1,lock+8,global);H(lock+2,0x2001,0x7008,0x4770);
    const f=[load,std,msg,ready],k=["literal-word","standard","message","message-wait"],pr=[[1,4],[1],[4],[]];
    const catalog={kinds:new Map(f.map((p,i)=>[ops[i],{kind:k[i],target:at(p)+1,params:pr[i],
        ...(i===3?{nativeYield:{tag:at(yieldReady)+1,width:26}}:{})}])),
        opcodes:new Map([[ops[5],{kind:"return",target:at(ret)+1,arity:0}]]),
        stds:new Map([[ops[1],{first:at(cart-4*slot),end:at(cart+8),at:at(std+24)-B}]])};
    const engine={base:at(base),end:at(base+256),runner:at(runner),catalog};
    return {r,at,H,W,V,L,root,child,open,task,menu,cart,txt,resume,ops,result,scheduler,opts:{engine,root:at(root)}};
}
let rejects=0;
for(const z of [0,0x300]){
    const f=fixture(z);
    f.r.readUInt8=function(p){
        t.notEqual(p,f.root+z+8,"parent outcome is not a granted read");
        t.notEqual(p,f.child+z+10,"next child script is not a granted read");
        t.notEqual(p,f.txt+z,"text is a separate renderer proof");
        return Buffer.prototype.readUInt8.call(this,p);
    };
    const y=discover(f.r,f.opts);
    t.equal(y.frontier,f.at(f.root+8));
    t.deepEqual(y.records.map(x=>[x.kind,x.operands]),[["literal-word",[0,f.at(f.txt)]],["standard",[3]],
        ["message",[0]],["message-wait",[]],["yes-no-menu",[20,8]],["return",[]]]);
    t.deepEqual(y.result,{address:f.result,width:2,schedulerState:f.scheduler,task:f.at(f.task)+1});
    t.deepEqual(y.readers,[{at:f.at(f.menu+4),reg:3,src:2,plus:0},{at:f.at(f.menu+10),reg:1,src:2,plus:0}]);
    t.equal(y.messageSource.childCursor,f.at(f.child+5));
    for(const edit of [
        f=>f.V(f.root+1,1),f=>f.V(f.root+7,4),f=>f.W(f.cart,f.at(f.child)+1),
        f=>f.V(f.child+7,32),f=>f.V(f.child+8,20),f=>f.V(f.child+9,f.ops[3]),
        f=>f.H(f.menu+10,0x7813),f=>f.H(f.menu+26,0x2800),f=>f.H(f.open+30,0x2000),
        f=>f.W(f.open+68,f.result+1),f=>f.H(f.task+80,0x2001),f=>f.W(f.task+112,f.result+2),
        f=>f.H(f.task+60,0xd114),f=>f.H(f.resume+4,0x2001),f=>f.W(f.resume+20,f.scheduler+1)
    ]){const f=fixture(z);edit(f);t.equal(discover(f.r,f.opts),null,edit.toString());rejects++;}
}
console.log("native confirmation transport: two relocations, strict Yes/No task, "+rejects+" denials");
