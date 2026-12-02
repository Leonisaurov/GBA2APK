"use strict";
const assert=require("node:assert/strict");
const {proveFramedThumb,proveLeafThumb}=require("./leaf-proof");
const {bindFramed}=require("./leaf-permit");
const ops=(...xs)=>{
    const b=Buffer.alloc(xs.length*2);
    xs.forEach((x,i)=>b.writeUInt16LE(x,2*i));return b;
};
function bl(from,to){
    const d=to-(from+4);
    return [0xf000|((d>>12)&0x7ff),0xf800|((d>>1)&0x7ff)];
}
function exercise(start,leaf) {
    const spec={start,entry:start|1,schedulerEdge:start-15,objectSize:16,
        reads:[[4,8]],writes:[[8,12]],publicKeys:[],conflicts:[]};
    const callee=proveLeafThumb(ops(0x227a,0x6082,0x4770),{...spec,
        start:leaf,entry:leaf|1,schedulerEdge:leaf-9});
    assert.ok(callee);
    // Conditional branch may skip a proved ordinary BL; both arms restore
    // exactly three words. The trusted caller already minted private entry.
    const source=ops(0xb530,0x6842,0x2a00,0xd101,...bl(start+8,leaf),0xbc30,0xbc01,0x4700);
    const p=proveFramedThumb(source,{...spec,callees:[callee]});
    assert.ok(p);
    assert.equal(p.calls.length,1);
    assert.deepEqual(p.calls[0],{pc:start+8,entry:leaf|1,continuation:(start+12)|1,spDelta:-12,returns:[(leaf+4)|1]});
    assert.deepEqual(p.sites.slice(-3).map(s=>s.spIn),[-12,-4,0]);
    const reject=(i,x)=>{
        const b=Buffer.from(source);b.writeUInt16LE(x,i*2);
        assert.equal(proveFramedThumb(b,{...spec,callees:[callee]}),null);
    };
    for(const [i,x] of [[0,0xb510],[1,0xb081],[1,0x6042],[2,0xdf00],[3,0xd102],[3,0xd100],
                        [4,source.readUInt16LE(8)^1],[5,0xe800],[6,0xbc10],[7,0xbc02],[8,0x4770]])reject(i,x);
    assert.equal(proveFramedThumb(source,{...spec,callees:[]}),null);
    assert.equal(proveFramedThumb(source,{...spec,callees:[{...callee}]}),null,"same-shaped user-supplied callee is not proof");
    assert.equal(proveFramedThumb(source,{...spec,callees:[callee],writes:[]}),null);

    const memory={
        canonicalStack:(lo,bytes)=>lo>=0x03007000&&lo+bytes<=0x03007ffc&&!(lo&3)&&bytes===12,
        canonicalRow:(lo,bytes)=>bytes===16&&!(lo&3)&&((lo>=0x02000000&&lo+bytes<=0x02040000)||(lo>=0x03000000&&lo+bytes<=0x03008000)),
        canonicalWrite:(lo,bytes)=>Number.isInteger(lo)&&Number.isInteger(bytes)&&bytes>0&&
            ((lo>=0x02000000&&lo+bytes<=0x02040000)||(lo>=0x03000000&&lo+bytes<=0x03008000))};
    assert.throws(()=>bindFramed({...p},memory),/unproved frame/);
    const a=bindFramed(p,memory);
    const outer=0x03007f00, sp=outer-12, row=0x02000600, lr=0x08000255, mode=0x3f, c=p.calls[0];
    const begin=(site=c.pc,stack=sp,target=c.entry,slot=lr)=>a.call(site,row,outer,stack,lr,slot,target,c.continuation,mode);
    const ret=(site=c.returns[0],stack=sp,continuation=c.continuation,m=mode)=>a.returned(site,row,stack,continuation,m);
    const enter=()=>a.continueAt(c.continuation,row,sp,mode);
    assert.equal(begin(c.pc+2),false);
    assert.equal(a.call(c.pc,sp,outer,sp,lr,lr,c.entry,c.continuation,mode),false,"row aliases return stack");
    assert.equal(begin(c.pc,sp-4),false);
    assert.equal(begin(c.pc,sp,c.entry+2),false);
    assert.equal(begin(c.pc,sp,c.entry,lr+2),false);
    assert.equal(ret(),false);
    assert.ok(begin());assert.equal(enter(),false,"raw continuation before epilogue");
    assert.ok(begin());assert.equal(ret(c.returns[0]+2),false,"wrong epilogue");
    assert.ok(begin());assert.equal(ret(c.returns[0],sp+4),false,"wrong SP");
    assert.ok(begin());assert.equal(ret(c.returns[0],sp,c.continuation+2),false,"wrong LR");
    assert.ok(begin());assert.equal(ret(c.returns[0],sp,c.continuation,0x12),false,"IRQ mode");
    for(const invalidate of [a.interrupt,a.checkpoint,a.reset,a.otherDispatch,()=>a.write(sp+8,4),()=>a.write(sp+0x8000,4)]){
        assert.ok(begin());invalidate();assert.equal(ret(),false);
    }
    assert.ok(begin());a.write(row+8,4);assert.ok(ret());assert.ok(enter());
    assert.ok(a.finish(start+16,outer,lr,mode));assert.equal(enter(),false);
    assert.ok(begin());assert.ok(ret());assert.ok(enter());
    assert.equal(a.finish(start+16,outer-4,lr,mode),false);
    assert.ok(begin());assert.ok(ret());assert.ok(enter());
    assert.equal(a.finish(start+16,outer,lr+2,mode),false);
}
exercise(0x08001100,0x080023a2);
exercise(0x08002502,0x08000c80);
console.log("PASS framed Thumb PUSH/POP return and exact ordinary leaf call across 2 relocations; fail-closed SP/IRQ/site guards");
