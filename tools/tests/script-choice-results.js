"use strict";
const t=require("node:assert/strict"),yesno=require("../script-choice-yesno"),api=require("../script-choice-results"),B=0x08000000;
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
    return {r,at,H,W,V,L,lit,root,child,open,task,menu,cart,txt,resume,ops,result,scheduler,opts:{engine,root:at(root)}};
}
function extend(z){
    const f=fixture(z),{at,H,W,V,L,lit,opts,root,result}=f,{catalog}=opts.engine,base=0x400,
        a=0xc00,g=0xc40,e=0xc80,cmp=0xcc0,half=0xd00,word=0xd20,go=0xd60,stop=0xd68,
        resolver=0xe00,hi=0xe48,matrix=0xe80,cap=0xec0,back=0xf00,first=0xf40,bound=0xf80,
        offset=root+8,y=0x6c0,n=0x6e0,rel=0x1000,all=0x1080,free=0x1100,hide=0x1110,
        get=0x1120,clear=0x1130,unfreeze=0x1140,arena=0x02008000+z;
    const p=[2,3,4,5,6,7],tags=[a,g,e,cap,rel,all],id=0x800b;
    p.forEach((v,i)=>W(base+4*v,at(tags[i])+1));
    catalog.opcodes.set(p[0],{kind:"compare",target:at(a)+1,arity:2});
    catalog.opcodes.set(p[1],{kind:"goto-if",target:at(g)+1,params:[1,4]});
    catalog.opcodes.set(p[2],{kind:"end",target:at(e)+1,arity:0});
    catalog.kinds.set(p[5],{kind:"release",target:at(all)+1,params:[]});
    V(offset,p[0]);H(offset+1,id,1);V(offset+5,p[1],1);W(offset+7,at(y));
    V(offset+11,p[0]);H(offset+12,id,0);V(offset+16,p[1],1);W(offset+18,at(n));V(offset+22,p[2]);
    V(n,0xa0,p[4],p[2]);V(y,0xb0);
    H(a,0xb530,0x1c04);L(a+4,half);H(a+8,0x0400,0x0c00);L(a+12,resolver);H(a+16,0x8805,0x1c20);
    L(a+20,half);H(a+24,0x1c01,0x0409,0x0c09,0x1c28);L(a+32,cmp);
    H(a+36,0x70a0,0x2000,0xbc30,0xbc02,0x4708);
    H(cmp,0xb500,0x0400,0x0c00,0x0409,0x0c09,0x4288,0xd201,0x2000,0xe004,
        0x4288,0xd001,0x2002,0xe000,0x2001,0xbc02,0x4708);
    H(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    H(g,0xb530,0x1c05,0x68a8,0x7804,0x3001,0x60a8,0x1c28);L(g+14,word);H(g+18,0x1c02);lit(g+20,1,g+56,at(matrix));
    H(g+22,0x0060,0x1900,0x78ab,0x18c0,0x1840,0x7800,0x2801,0xd103,0x1c28,0x1c11);L(g+42,go);
    H(g+46,0x2000,0xbc30,0xbc02,0x4708);
    H(word,0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
        0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708);
    V(matrix,1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1);
    H(go,0x6081,0x4770);H(stop,0x2100,0x7041,0x6081,0x4770);H(e,0xb500);L(e+2,stop);H(e+6,0x2000,0xbc02,0x4708);
    H(resolver,0xb570,0x0400,0x0c04,0x1c26);lit(resolver+8,0,resolver+20,0x3fff);
    H(resolver+10,0x4284,0xd804,0x2000);H(resolver+24,0x0420,0x2800,0xdb00|((hi-resolver-32)>>1));
    lit(hi,0,hi+24,at(first));lit(hi+2,3,hi+28,0xffff8000);
    H(hi+4,0x18f1,0x0089,0x1809,0x6808,0xbc70,0xbc02,0x4708);
    H(cap,0xb500);L(cap+2,half);H(cap+6,0x0400,0x0b80);lit(cap+10,1,cap+56,at(bound));H(cap+12,0x1841);
    lit(cap+14,0,cap+60,at(bound+4));H(cap+16,0x4281,0xd207,0x6808);L(cap+22,back);
    H(cap+26,0xe009);H(cap+48,0x2000,0xbc02,0x4708);H(back,0x4700);
    for(let i=0;i<16;i++)W(first+4*i,i===id-0x8000?result:arena+2*i);
    H(all,0xb500);L(all+2,hide);H(all+6,0x20ff,0x2100,0x2200);L(all+12,get);
    H(all+16,0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080);lit(all+28,1,all+56,arena);H(all+30,0x1840);
    L(all+32,clear);L(all+36,free);L(all+40,unfreeze);H(all+44,0x2000,0xbc02,0x4708);
    H(rel,0xb510);L(rel+2,hide);lit(rel+6,4,rel+80,arena);lit(rel+8,0,rel+84,arena+576);
    H(rel+10,0x7801,0x00c8,0x1840,0x0080,0x1901,0x7808,0x07c0,0x2800,0xd002,0x1c08);
    L(rel+30,clear);H(rel+34,0x20ff,0x2100,0x2200);L(rel+40,get);
    H(rel+44,0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080,0x1900);L(rel+58,clear);
    L(rel+62,free);L(rel+66,unfreeze);H(rel+70,0x2000,0xbc10,0xbc02,0x4708);
    return {...f,offset,y,n,hi,id,first,matrix,rel,cap,engine:opts.engine,prompt:yesno.discover(f.r,opts)};
}
let count=0;
for(const z of [0,0x300]){
    const f=extend(z),run=f=>api.discover(f.r,{engine:f.engine,prompt:f.prompt});
    for(const method of ["readUInt8","readUInt16LE","readUInt32LE"]){
        f.r[method]=function(p){
            const len=method==="readUInt8"?1:method==="readUInt16LE"?2:4;
            t.ok(![f.n,f.y,f.offset+23].some(x=>p<=x+z&&x+z<p+len),"do not read either outcome or the next parent");
            return Buffer.prototype[method].call(this,p);
        };
    }
    const a=run(f);
    t.equal(a.kind,"starter-choice-results");
    t.deepEqual(a.records.map(x=>x.kind),["compare","goto-if","compare","goto-if","end"]);
    t.deepEqual(a.rows.map(x=>[x.site,x.cursor,x.addr]),[
        [f.at(f.hi+10),f.at(f.offset+3),f.result],[f.at(f.hi+10),f.at(f.offset+14),f.result]]);
    t.doesNotMatch(api.source(a.rows),/return g\.readProvedCartWord/);
    t.match(api.source(a.rows,()=>"activeOwner"),/activeOwner.*return g\.readProvedCartWord/);
    const hide={...f.engine,results:a,answer:0,offset:a.no.target,frontier:a.no.releaseAt};
    t.deepEqual(api.noTail(f.r,{engine:f.engine,results:a,hide}).records.map(x=>x.kind),["release-map-actors","end"]);
    [
        f=>f.H(f.offset+3,0),f=>f.H(f.offset+12,f.id+1),f=>f.H(f.offset+14,2),
        f=>f.V(f.offset+6,0),f=>f.W(f.offset+7,f.at(f.n)),f=>f.W(f.offset+18,f.at(f.offset)),
        f=>f.V(f.matrix+4,0),f=>f.H(f.hi+10,0x6809),f=>f.H(f.cap+16,0x4280),
        f=>f.W(f.first+4*(f.id-0x8000),f.result+2),f=>f.W(f.first,123),
        f=>f.prompt.result.schedulerState++,f=>f.prompt.frontier++
    ].forEach(edit=>{const u=extend(z);edit(u);t.equal(run(u),null,edit.toString());count++;});
    for(const bad of [{answer:1},{results:{...a}},{offset:a.yes.target},{frontier:a.no.releaseAt+1}]){
        t.equal(api.noTail(f.r,{engine:f.engine,results:a,hide:{...hide,...bad}}),null);count++;
    }
    f.H(f.rel+24,0x07c1);
    t.equal(api.noTail(f.r,{engine:f.engine,results:a,hide}),null);count++;
}
console.log(`native starter answer: 2 relocated proofs and ${count} denials; no award body read`);
