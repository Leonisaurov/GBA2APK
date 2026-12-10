"use strict";
const assert=require("node:assert/strict");
const {proveLeafThumb}=require("./leaf-proof");
const {bind}=require("./leaf-permit");
const ops=(...xs)=>{
    const b=Buffer.alloc(xs.length*2);
    xs.forEach((x,i)=>b.writeUInt16LE(x,2*i));
    return b;
};
function exercise(start, edge){
    // Original synthetic leaf: read r0+4, compare, optionally write r0+8.
    // BNE skips the two-effect instructions and arrives at BX LR.
    const code=ops(0x6842,0x2a00,0xd101,0x227a,0x6082,0x4770);
    const spec={start,entry:start|1,schedulerEdge:edge,objectSize:16,
        reads:[[4,8]],writes:[[8,12]],publicKeys:[edge],conflicts:[[start+12,start+20]]};
    const p=proveLeafThumb(code,spec);
    assert.ok(p);
    assert.equal(p.sites.length,6);
    assert.deepEqual(p.sites[2].edges,[start+6,start+10]);
    assert.deepEqual(p.sites[4].mem,{at:8,width:4});
    assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.sites[0]));
    const change=(i,x)=>{const b=Buffer.from(code);b.writeUInt16LE(x,2*i);return b;};
    for(const [i,x] of [[0,0x684a],[1,0x2001],[2,0xd1fe],[2,0xd110],[2,0xdf00],
                        [3,0xf000],[4,0x60c2],[5,0x4718],[5,0x46c0]]){
        assert.equal(proveLeafThumb(change(i,x),spec),null, `unsupported opcode/edge ${x.toString(16)}`);
    }
    assert.equal(proveLeafThumb(code,{...spec,writes:[]}),null);
    assert.equal(proveLeafThumb(code,{...spec,reads:[[5,8]]}),null);
    assert.equal(proveLeafThumb(code,{...spec,publicKeys:[start+6]}),null);
    assert.equal(proveLeafThumb(code,{...spec,conflicts:[[start-2,start+2]]}),null);
    assert.equal(proveLeafThumb(code,{...spec,schedulerEdge:start+5}),null);
    assert.equal(proveLeafThumb(Buffer.concat([code,ops(0x0000)]),spec),null);
    assert.equal(proveLeafThumb(code,{...spec,entry:start}),null);

    const row=0x02000610, guestReturn=edge+4;
    let slot=p.entry;
    const a=bind(p,r=>r===row?slot:0,{
        validCanonicalRow:(r,n)=>r===row&&n===16,
        validCanonicalWrite:(lo,n)=>Number.isInteger(lo)&&lo>=0x02000000&&
            Number.isInteger(n)&&n>0&&lo+n<=0x02040000,
        validCallerReturn:lr=>lr===guestReturn});
    const mint=()=>a.mint(edge,row,guestReturn,0x3f);
    const use=(k=p.entry,r=row,lr=guestReturn,mode=0x3f)=>a.redeem(k,r,lr,mode);
    assert.equal(use(),false,"guest-shaped values alone cannot enter");
    assert.equal(a.mint(edge+2,row,guestReturn,0x3f),false);
    assert.equal(a.mint(edge,row+1,guestReturn,0x3f),false);
    assert.ok(mint());
    a.write(row-4,4);
    a.write(row+16,1);
    assert.ok(use(),"canonical disjoint CPU/DMA extent does not revoke");
    assert.equal(use(),false,"no replay");
    assert.ok(mint());a.write(row-4,8);
    assert.equal(use(),false,"overlap invalidates even if bytes written are identical");
    assert.ok(mint());a.write(row+0x40000,4);
    assert.equal(use(),false,"noncanonical/alias notification cannot be ignored");
    assert.ok(mint());a.write(row,0);
    assert.equal(use(),false,"malformed host write does not pass");
    assert.ok(mint());assert.equal(use(p.entry+2),false);
    assert.equal(use(),false,"wrong next edge consumes permit");
    assert.ok(mint());assert.equal(use(p.entry,row,guestReturn,0x12),false);
    assert.ok(mint());assert.equal(use(p.entry,row,guestReturn+2),false);
    assert.ok(mint());slot^=2;assert.equal(use(),false);slot^=2;
    for(const stop of [a.interrupt,a.checkpoint,a.reset]){
        assert.ok(mint());stop();assert.equal(use(),false);
    }
}
exercise(0x08001100,0x0800b241);
exercise(0x08013302,0x0801b433);
console.log("PASS relocated bounded-leaf CFG and private one-shot entry/write/reset contract");
