"use strict";
const a=require("node:assert/strict"),{prove,emit,proveParent,emitChild,emitParent,emitParents,emitChildren}=require("../script-lookahead");
const BASE=0x08000000;
for(const [o,ram] of [[0,0x03000340],[0x600,0x02003200]]){
    const r=Buffer.alloc(0x2000),p=0x200+o,q=p+0x100,tag=(BASE+p)|1,site=BASE+q+6,link=(BASE+p+30)|1,
        h=(n,v)=>r.writeUInt16LE(v,n),w=(n,v)=>r.writeUInt32LE(v>>>0,n);
    const ops=(p,...v)=>v.forEach((x,i)=>h(p+2*i,x));
    const lit=(p,reg,pool,val)=>{h(p,0x4800|reg<<8|(pool-((p+4)&~3))/4);w(pool,val);};
    const bl=(p,t)=>{const f=t-p-4;h(p,0xf000|(f>>12&2047));h(p+2,0xf800|(f>>1&2047));};
    ops(p,0xb510,0,0x8dc1,0x2001,0x4008,0x2800,0xd13d,0x2002,0x4008,0x2800,0xd139,0,
        0x6820,0,0,0x0600,0x0e00,0x2801,0xd123,0x6820);
    lit(p+2,0,p+88,ram+0x100);lit(p+22,4,p+92,ram);bl(p+26,q);
    ops(q,0xb500,0x1c02,0x6890,0x7800,0x2803,0xd107,0x7811,0x3901,0x0089,
        0x1c10,0x300c,0x1840,0x6800,0x7800,0x386b,0x0600,0x0e00,0x2801,
        0xd801,0x2001,0xe000,0x2000,0xbc02,0x4708);
    const owner={tag,width:164,contextSlot:ram},proof=prove(r,owner);
    a.deepEqual(proof,{site,returnLink:link});
    a.notEqual(proof.site,BASE+q+26);
    a.equal(prove(r,{...owner,contextSlot:ram+4}),null);
    a.equal(prove(r,{...owner,width:160}),null);
    for(const [at,op] of [[p+4,0x8d81],[p+10,0x2801],[p+12,0xd03d],[p+24,0x6818],
        [p+38,0x6818],[q+2,0x1c03],[q+4,0x68d0],[q+6,0x7840],[q+8,0x2804],
        [q+10,0xd007],[q+22,0x1800],[q+26,0x7801],[q+46,0x4700]]){
        const x=Buffer.from(r);x.writeUInt16LE(op,at);a.equal(prove(x,owner),null);
    }
    const method=new Function("g","R","NativeScriptRecords",emit(proof,0).replace("int ctx","let ctx"));
    for(const [lr,saved,ctx,typed,hit] of [
        [link,link,ram+0x200,true,true],[link,link,ram+0x200,true,false],
        [link+2,link,ram+0x200,false,false],[link,link+2,ram+0x200,false,false],
        [link,link,ram+0x201,false,false],[link,link,0x03007ff8,false,false],
        [link,link,0x04000000,false,false]]){
        const R=Array(16).fill(0x4321),addr=BASE+q+0x80+(hit?0:1);
        R[0]=addr;R[2]=ctx;R[14]=lr;
        const expected=R.slice(),calls=[];
        const g={copyStackWord(off){a.equal(off,0);return saved;},rb(p){calls.push("raw");a.equal(p,addr);return 0x88;}};
        method(g,R,{command0(g,p){calls.push("command");a.equal(p,addr);return hit?0xf2:g.rb(p);}});
        expected[0]=hit?0xf2:0x88;
        a.deepEqual(R,expected);a.deepEqual(calls,typed?(hit?["command"]:["command","raw"]):["raw"]);
    }
    const parent=BASE+p+0x300,child=parent+0x40,cart=parent+0x80,base=parent+0x100;
    w(cart-BASE,child);
    function record(offset,opcode,kind){
        const target=BASE+p+0x701+opcode*2;
        r.writeUInt8(opcode,offset-BASE);w(base-BASE+4*opcode,target);
        return {offset,opcode,kind,target};
    }
    const wait=record(parent+8,0x6b,"wait"),ret=record(child+7,3,"return"),
        button={...record(child+6,0x32,"button-wait"),nativeYield:owner},
        std=record(parent+6,9,"standard");
    const compact={parent,child,cart,base,end:base+0x200,continuation:parent+8,
        buttonReturnCursor:child+7,records:[ret,button,std]};
    const pair=proveParent(r,{compact,wait});
    a.equal(pair.site,site);a.equal(pair.parentSite,BASE+q+26);
    a.equal(proveParent(r,{compact,wait:{...wait,offset:wait.offset+1}}),null);
    a.equal(proveParent(r,{compact,wait:{...wait,target:wait.target+2}}),null);
    a.equal(proveParent(r,{compact:{...compact,buttonReturnCursor:child+6},wait}),null);
    const patch=Buffer.from(r);patch.writeUInt8(0x6c,wait.offset-BASE);
    a.equal(proveParent(patch,{compact,wait}),null);

    for(const current of [false,true]){
        const siteCode=current?emitChild(pair,0):emitParent(pair);
        const run=new Function("g","R","NativeScriptRecords",siteCode.replaceAll("int ","let "));
        const addr=current?ret.offset:wait.offset,sp=ram+0x100,ctx=ram+0x300;
        const good=new Map([[sp,link],[ram,ctx],[ctx,2],[ctx+8,ret.offset],[ctx+16,wait.offset]]);
        function check(change,hit){
            const regs=Array(16).fill(0x1234),mem=new Map(good),calls=[];
            regs[13]=sp;regs[14]=link;regs[2]=ctx;regs[0]=addr;regs[1]=4;
            change(regs,mem);
            const before=regs.slice(),v=current?3:0x6b;
            const g={copyStackWord(off){return mem.get(regs[13]+off)??-1;},
                copyStackWordAvailable(off){return mem.has(regs[13]+off);},
                rb(x){a.equal(x,before[0]);calls.push("raw");return 0xee;},
                readProvedCartByte(x,b){a.equal(x,addr);a.equal(b,v);calls.push("proved");return v^0x80;}};
            run(g,regs,{command0(g,p){return g.rb(p);}});
            before[0]=hit?v^0x80:0xee;
            a.deepEqual(regs,before);a.deepEqual(calls,[hit?"proved":"raw"]);
        }
        check(()=>{},true);
        check((r,m)=>m.set(sp,link+2),false);
        check((r,m)=>m.set(ram,ctx+0x40),false);
        check((r,m)=>m.set(ctx+8,ret.offset+1),false);
        check(r=>r[0]++,false);
        if(!current){
            check((r,m)=>m.set(ctx+16,wait.offset+1),false);
            check((r,m)=>m.set(ctx,0),false);
            check((r,m)=>m.set(ctx,20),false);
            check(r=>r[1]=0,false);
            check((r,m)=>m.delete(ctx),false);
        }
    }
    // Different compact parent, same physical lookahead loads; one
    // additional child proves no crossed parent/RETURN privilege.
    const parent2=parent+0x20,child2=child+0x20,cart2=cart+4;
    w(cart2-BASE,child2);
    const wait2=record(parent2+8,0x68,"close"),ret2=record(child2+7,3,"return"),
        button2={...record(child2+6,0x32,"button-wait"),nativeYield:owner},
        std2=record(parent2+6,9,"standard");
    const compact2={...compact,parent:parent2,child:child2,cart:cart2,continuation:parent2+8,
        buttonReturnCursor:child2+7,records:[ret2,button2,std2]};
    const pair2=proveParent(r,{compact:compact2,wait:wait2});
    const parents=emitParents([pair2,pair]),children=emitChildren([pair2,pair]);
    a.equal(parents,emitParents([pair,pair2,pair]));
    a.equal(emitParents([pair,{...pair,parentOpcode:0x68}]),null);
    a.equal(emitParents([pair,{...pair2,contextSlot:ram+4}]),null);
    a.equal(emitChildren([pair,{...pair2,returnLink:link+2}],0),null);
    a.equal(emitParents([pair]),emitParent(pair));
    a.equal(emitChildren([pair],0),emitChild(pair,0));
    const execute=(code,p,active,saved,depth=2)=>{
        const R=Array(16).fill(0),sp=ram+0x100,ctx=ram+0x300,read=[];
        R[0]=p;R[1]=4;R[2]=ctx;R[13]=sp;R[14]=link;
        const mem=new Map([[sp,link],[ram,ctx],[ctx,depth],[ctx+8,active],[ctx+16,saved]]);
        const g={copyStackWord(off){return mem.get(sp+off)??-1;},copyStackWordAvailable(off){return mem.has(sp+off);},
            rb(x){read.push(["raw",x]);return 0xee;},readProvedCartByte(x,v){read.push(["typed",x]);return v;}};
        new Function("g","R","NativeScriptRecords",code.replaceAll("int ","let "))(g,R,{command0(g,p){return g.rb(p);}});
        a.equal(read.length,1);return [R[0],...read[0]];
    };
    a.deepEqual(execute(parents,pair.parent,pair.child,pair.parent),[0x6b,"typed",pair.parent]);
    a.deepEqual(execute(parents,pair2.parent,pair2.child,pair2.parent),[0x68,"typed",pair2.parent]);
    a.deepEqual(execute(parents,pair2.parent,pair.child,pair2.parent),[0xee,"raw",pair2.parent]);
    a.deepEqual(execute(parents,pair2.parent,pair2.child,pair.parent),[0xee,"raw",pair2.parent]);
    a.deepEqual(execute(parents,pair2.parent,pair2.child,pair2.parent,20),[0xee,"raw",pair2.parent]);
    a.deepEqual(execute(parents,pair2.parent+1,pair2.child,pair2.parent+1),[0xee,"raw",pair2.parent+1]);
    a.deepEqual(execute(children,pair.child,pair.child,pair.parent),[3,"typed",pair.child]);
    a.deepEqual(execute(children,pair2.child,pair2.child,pair2.parent),[3,"typed",pair2.child]);
    a.deepEqual(execute(children,pair2.child,pair.child,pair2.parent),[0xee,"raw",pair2.child]);
}
console.log("PASS two relocated current VM cursor lookaheads, exact wait parent, local guards, and unchanged fallback");
