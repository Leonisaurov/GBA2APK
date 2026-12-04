"use strict";
const assert=require("node:assert/strict"),{discover}=require("../script-starter-rival-approach");
const R=0x08000000;
function fixture(d){
    const A=n=>R+d+n,rom=Buffer.alloc(0x5000);
    const b=(p,v)=>rom.writeUInt8(v,p-R),h=(p,v)=>rom.writeUInt16LE(v,p-R),w=(p,v)=>rom.writeUInt32LE(v,p-R);
    const hs=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,to)=>{const x=to-p-4;hs(p,0xf000|(x>>12&2047),0xf800|(x>>1&2047));};
    const lit=(p,r,k,to)=>{h(p,0x4800|r<<8|(k-((p+4)&~3))/4);w(k,to);};
    const [base,runner,offset,cmp,gp,goto,stop,stopLeaf,cursor,half,word,table,close,closeBody,apply,wait,priorAt,
        header,events,actor,ad,bank,ordinaryInit,ordinaryTick,terminal,countedInit,countedTick,lookup]=
        [0x200,0x600,0xa00,0x1000,0x1080,0x1100,0x1180,0x1280,0x1300,0x1380,0x1400,0x1480,0x1500,0x1580,0x1600,0x1680,0x1700,
          0x1800,0x1900,0x1980,0x1a00,0x1b00,0x1d00,0x1e00,0x1f00,0x2000,0x2100,0x2200].map(A);
    const id=8,join=offset+100,variable=0x4031,end=base+512;
    const rec=(p,op,t,kind,params=[],operands=[])=>{b(p,op);w(base+4*op,t|1);return {offset:p,opcode:op,target:t|1,kind,params,operands};};
    const needCmp=rec(A(0x900),31,cmp,"compare"),needGo=rec(A(0x910),32,gp,"goto-if");
    bl(cmp+4,half);bl(cmp+20,half);bl(gp+14,word);lit(gp+20,1,gp+56,table);bl(gp+42,cursor);
    [1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1].forEach((v,i)=>b(table+i,v));
    hs(cursor,0x6081,0x4770);
    hs(goto,0xb510,0x1c04);bl(goto+4,word);hs(goto+8,0x1c01,0x1c20);bl(goto+12,cursor);hs(goto+16,0x2000,0xbc10,0xbc02,0x4708);
    h(stop,0xb500);bl(stop+2,stopLeaf);hs(stop+6,0x2000,0xbc02,0x4708);hs(stopLeaf,0x2100,0x7041,0x6081,0x4770);
    h(close,0xb500);bl(close+2,closeBody);hs(close+6,0x2000,0xbc02,0x4708);
    h(closeBody,0xb500);hs(closeBody+6,0x2000,0x2101);hs(closeBody+16,0x2000,0x7008,0xbc01,0x4700);
    const c=rec(offset-1,33,close,"close-message");
    rec(offset+33,34,stop,"end"); const rows=[];
    for(let i=0;i<3;i++){
        const p=offset+i*11,dest=offset+112+i*16,src=A(0x2800+16*i),root=A(0x880+i*8),sel=3-i;
        const s=rec(root,35,A(0x2300),"var",[2,2],[variable,sel]);h(root+1,variable);h(root+3,sel);
        rows.push({root,frontier:root+5,records:[null,null,s,null,null,null,needCmp,needGo]});
        rec(p,31,cmp,"compare");h(p+1,variable);h(p+3,sel);rec(p+5,32,gp,"goto-if");b(p+6,1);w(p+7,dest);
        rec(dest,36,apply,"apply");h(dest+1,id);w(dest+3,src);rec(dest+7,37,wait,"wait");h(dest+8,0);
        rec(dest+10,38,goto,"goto");w(dest+11,join);rec(dest+15,34,stop,"end");
        [16,19,i?46:17,254].forEach((v,j)=>b(src+j,v));
    }
    const copy=rec(offset-60,39,A(0x2480),"copy-starter-selector",[2,2],[0x4040,variable]);
    w(header+4,events);b(events,1);w(events+4,actor);b(actor,id);
    hs(ad,0xb510,0x1c04);lit(ad+4,2,ad+32,bank);
    hs(ad+6,0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,0x0092,0x1812,0x6812,0x1c20);
    bl(ad+26,ad+40);h(ad+40,0x4710);
    hs(terminal,0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770);
    let known,tail;
    [16,19,17,46].forEach((code,i)=>{
        const a=A(0x3000+0x80*i),k=a+56,row=A(0x2400+16*i),cell=bank+4*code,dir=[1,4,2,2][i],entries=[a|1,k|1,terminal|1];
        w(cell,row);entries.forEach((v,j)=>w(row+4*j,v));
        if(code!==46){
            hs(a,0xb530,0x1c04,0x1c0d,0x2200|dir,0x2300);bl(a+10,ordinaryInit);hs(a+14,0x1c20,0x1c29);
            bl(a+18,k);hs(a+22,0x0600,0x0e00,0xbc30,0xbc02,0x4708);hs(k,0xb510,0x1c0c);bl(k+4,ordinaryTick);
            hs(k+8,0x0600,0x2800,0xd101,0x2000,0xe002,0x2002,0x8660,0x2001,0xbc10,0xbc02,0x4708);
            if(code===17)known={action:code,direction:dir,entries,cell,row,init:ordinaryInit,tick:ordinaryTick};
        }else{
            hs(a,0xb530,0xb081,0x1c04,0x1c0d,0x2000|dir);
            bl(a+10,lookup);bl(a+30,countedInit);bl(a+38,k);
            tail={kind:"counted-tail",action:code,direction:dir,entries,cell,row,init:countedInit,tick:k,directionLookup:lookup};
        }
    });
    const priorRecords=[rec(priorAt,36,apply,"apply"),rec(priorAt+7,37,wait,"wait")];
    h(priorAt+1,id);h(priorAt+8,0);
    const owner={id,header,events,objectRow:actor},object={id,arena:0x03001000,resolver:A(0x2600),mapGroup:4,mapNumber:3},task={};
    const old={kind:"offline-paired-movement-shape",base,end,runner,apply:priorAt,wait:priorAt+7,owner,object,task,action:{dispatcher:ad,handlers:[tail]}};
    const prior={stream:old,offset:priorAt,frontier:priorAt+10,records:priorRecords};
    const phases={walks:[{stream:{task,action:{dispatcher:ad,handlers:[known]}}},
        {stream:{task,object,owner,action:{dispatcher:ad,handlers:[tail]}}}]};
    const previous={kind:"offline-structure-only",task,object,action:{dispatcher:ad},apply:{handler:apply|1},wait:{handler:wait|1,continuation:A(0x1690)|1}};
    const reward={kind:"starter-reward-suffix",base,end,runner,frontier:offset-45,half,word,records:[copy],
        give:{choice:{kind:"offline-object-choice-proof",header,events,group:4,number:3,rows}}};
    const args={nickname:{kind:"starter-nickname-no",offset:reward.frontier,frontier:offset,reward,no:{target:offset-1},close:c,records:[c]},
        prior,phases,previous,catalog:{opcodes:new Map([[31,{kind:"compare",target:cmp|1}],[32,{kind:"goto-if",target:gp|1}]])}};
    return {rom,args,h,b,w,join,offset,actor,table,bank};
}
for(const delta of [0,0x444]){
    const f=fixture(delta), check=(a=f.args,guard)=>discover(f.rom,a,guard), out=check();
    assert.equal(out?.kind,"starter-rival-approach");
    assert.equal(out.frontier,f.join);assert.equal(out.records.length,15);assert.equal(out.streams.length,3);
    assert.deepEqual(out.branches.map(q=>q.selector),[3,2,1]);
    assert.equal(out.streams[0].action.handlers.at(-1).direction,2);
    assert.equal(out.streams[2].action.handlers.at(-1).kind,"counted-tail");
    assert.equal(check(f.args,a=>a===out.streams[0].movement.start),null);
    assert.equal(check({...f.args,nickname:{...f.args.nickname,close:{...f.args.nickname.close}}}),null);
    for(const [p,v] of [[f.offset+3,2],[f.offset+6,4],[out.branches[0].start+1,7],[out.branches[1].wait+1,8],
        [out.branches[1].jump+1,0],[f.actor,7],[f.table,0],[f.bank+16*4,0]]){
        const o=f.rom.readUInt16LE(p-R);f.h(p,v);assert.equal(check(),null);f.h(p,o);
    }
    f.b(f.join,0xff);assert.deepEqual(check(),out);
}
console.log("starter rival approach: two relocated cases, 20 denials");
