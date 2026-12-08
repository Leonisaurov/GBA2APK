"use strict";
const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {prepare,createState}=require("../wram-code-image-receipts");
const {inspect}=require("../arm-rooted-fragment-install");
const {fixture,layouts}=require("./fragmented-wram-live");
const B=0x08000000;
let declined=0,checks=0;
function eq(x,y){assert.equal(x,y);checks++;}
for(const s of layouts){
    const {rom}=fixture(s,"complete");
    const owner=(id,offset,bytes)=>({id,source:B+offset,bytes,provenance:"attested-immutable-rom-owner"});
    const addr=s.ram, target=(addr+8)|1,link=(addr+4)|1;
    const plan=inspect(rom,{romSha256:createHash("sha256").update(rom).digest("hex"),
        destination:addr,bytes:12,thumbBl:[{address:addr,target}],
        owners:[owner("prefix",s.prefix,2),owner("suffix",s.suffix,10)]});
    assert.equal(plan.status,"composed-image-at-attested-launch");
    // Independent static expected instruction/byte map from the fixture's
    // declared native geometry, not by echoing interval coordinates.
    const heads=[0,4,6,8,10].map(n=>{
        const width=n===0?4:2;
        const origins=Array.from({length:width},(_,i)=>{
            const o=n+i, p=o<2;
            return {owner:p?"prefix":"suffix",source:B+(p?s.prefix+o:s.suffix+o-2),
                writer:addr+(p?0:2),writerBytes:p?2:10};
        });
        return {address:addr+n,isa:"Thumb",width,origins,...(!n?{target,link}:{})};
    });
    const opaque=prepare(plan,heads);
    assert.equal(opaque.status,"verified-image-receipts",JSON.stringify(opaque));
    eq(opaque.status,"verified-image-receipts");eq(opaque.admission,false);eq(opaque.instructions,5);
    const clone=prepare(plan,heads);
    eq(createState({...opaque}),null);
    const lower={destination:addr+s.mirror,source:B+s.prefix,bytes:2,owner:"prefix"};
    const upper={destination:addr+2+s.mirror*2,source:B+s.suffix,bytes:10,owner:"suffix"};
    for(const [first,second] of [[lower,upper],[upper,lower]]){
        const st=createState(opaque);
        eq(st.check(opaque,addr|1),false);
        eq(st.complete(first),true);eq(st.check(opaque,addr|1),false);
        eq(st.complete({...second,owner:"same-bytes-other-owner"}),false);
        eq(st.complete({...second,source:second.source+2}),false);
        eq(st.complete({...second,bytes:second.bytes+2}),false);
        eq(st.check(opaque,addr|1),false);
        eq(st.complete(second),true);eq(st.check(opaque,addr|1),true);
        eq(st.check(opaque,target),true);eq(st.check(opaque,link),true);
        eq(st.check(opaque,addr),false);eq(st.check(clone,addr|1),false);
        eq(st.check(opaque,addr+3),false); // BL suffix is not an entry
        eq(st.check(opaque,addr+s.mirror|1),false); // logical PC differs
        eq(st.invalidate(addr-1,1),true);eq(st.invalidate(addr+12,1),true);
        eq(st.check(opaque,addr|1),true); // adjacent writes do not poison
        for(const [lane,receipt] of [[0,lower],[1,lower],[2,upper],[3,upper]]){
            eq(st.invalidate(addr+s.mirror*3+lane,1),true);
            eq(st.check(opaque,addr|1),false);eq(st.check(opaque,target),true);
            eq(st.complete(receipt),true);eq(st.check(opaque,addr|1),true);
        }
        eq(st.invalidate(addr+2,10),true);
        eq(st.check(opaque,target),false);eq(st.check(opaque,addr|1),false);
        eq(st.complete(upper),true);eq(st.check(opaque,addr|1),true);
        const edge=(addr&0xff000000)+(addr>=0x03000000?0x7ffb:0x3ffff);
        eq(st.invalidate(edge,2),false);eq(st.check(opaque,addr|1),false);
    }
    function deny(mutation){
        const p=structuredClone(plan),h=structuredClone(heads);
        mutation(p,h);
        const result=prepare(p,h); assert.equal(result.status,"indeterminate",JSON.stringify(result));
        assert.equal(result.admission,false);assert.equal(createState(result),null);declined++;
    }
    deny(p=>p.admission=true);
    deny(p=>p.intervals[1].destination++);
    deny(p=>p.intervals[1].writerBytes=8);
    deny(p=>p.intervals[1].source++);
    deny(p=>p.intervals[1].owner="wrong");
    deny(p=>p.pairs[0].sourceHalves.reverse());
    deny(p=>p.pairs[0].link+=2);
    deny(p=>p.launchKey+=s.mirror);
    deny((p,h)=>h[0].origins[3].source++);
    deny((p,h)=>h[0].origins[1].writerBytes=4);
    deny((p,h)=>h[0].target+=2);
    deny((p,h)=>h[0].width=2);
    deny((p,h)=>h[0].isa="ARM");
    deny((p,h)=>h.push({...h[1],address:addr+2}));
    deny((p,h)=>h.splice(1,1));
    deny((p,h)=>h.splice(3,1));
    deny((p,h)=>h[2].address=addr+12);
}
console.log("WRAM image receipt model: two rooted layouts, "+checks+" identity/coverage checks and "+declined+" declines; no RAM execution");
