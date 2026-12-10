"use strict";
const z=require("node:assert/strict"),{discover}=require("../script-rival-battle-final-approach");
for(const delta of [0,0x600]){
    const B=0x08000000+delta,A=n=>B+n,rom=Buffer.alloc(delta+0x5a00),
        b=(p,v)=>rom.writeUInt8(v,delta+p),h=(p,v)=>rom.writeUInt16LE(v,delta+p),
        w=(p,v)=>rom.writeUInt32LE(v>>>0,delta+p),
        hs=(p,...xs)=>xs.forEach((v,i)=>h(p+2*i,v)),
        l=(p,q)=>{const d=q-p-4;hs(p,0xf000|(d>>12&2047),0xf800|(d>>1&2047));},
        li=(p,r,q,v)=>{h(p,0x4800|(r<<8)|((q-((p+4)&~3))/4));w(q,v);};
    const ix={base:0x200,runner:0x600,header:0x1000,events:0x1040,objects:0x1080,coords:0x1100,
        common:0x1400,apply:0x2400,wait:0x2480,go:0x2500,stop:0x2580,word:0x2600,cont:0x2680,
        store:0x2700,ad:0x2800,bank:0x2900,row0:0x2a00,row1:0x2a20,init:0x3100,tick:0x3200,
        done:0x3300,cmp:0x3400,ifgo:0x3500},k=Object.fromEntries(Object.entries(ix).map(([s,n])=>[s,A(n)])),
        bind={base:k.base,end:k.base+0x180,runner:k.runner},
        mapSlot=0x03005000+delta,arena=0x02014000+delta,id=8,tag=p=>p|1;
    const ops=[0,k.apply,k.wait,k.go,k.stop,k.cmp,k.ifgo];
    for(let i=1;i<ops.length;i++)w(ix.base+4*i,tag(ops[i]));
    h(ix.wait,0x4770);h(ix.stop,0x4770);h(ix.cont,0x4770);
    h(ix.apply,0xb530);li(ix.apply+34,1,ix.apply+64,mapSlot);hs(ix.apply+36,0x680a,0x7951,0x7912);
    hs(ix.go,0xb510,0x1c04);l(ix.go+4,ix.word);hs(ix.go+8,0x1c01,0x1c20);l(ix.go+12,ix.store);
    hs(ix.go+16,0x2000,0xbc10,0xbc02,0x4708);hs(ix.store,0x6081,0x4770);
    hs(ix.ad,0xb510,0x1c04);li(ix.ad+4,2,ix.ad+40,k.bank);hs(ix.ad+6,0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,
        0x0092,0x1812,0x6812,0x1c20);l(ix.ad+26,0x28c0);h(0x28c0,0x4710);
    hs(ix.init,0xb5f0,0x4647,0xb480,0xb085,0x1c05,0x4688,0x1c1c,0x0612,0x0e12,0x0624,0x0e24,0x4669);
    hs(ix.tick,0xb530,0x1c04,0x1c0d,0x1c28);l(ix.tick+8,ix.store);
    hs(ix.tick+12,0x0600,0x2800,0xd101,0x2000,0xe00d,0x1c20);l(ix.tick+24,ix.store);
    hs(ix.tick+28,0x7820,0x2108,0x4308,0x7020,0x1c2a,0x322c,0x7810,0x2140,0x4308,0x7010,
        0x2001,0xbc30,0xbc02,0x4708);
    hs(ix.done,0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770);
    for(const [i,[op,dir]] of [[0x12,3],[0x10,1]].entries()){
        const row=ix.row0+32*i,a=0x2c00+128*i,t=a+46;
        w(ix.bank+4*op,A(row));[a,t,ix.done].forEach((p,j)=>w(row+4*j,tag(A(p))));
        hs(a,0xb530,0x1c04,0x1c0d,0x2200|dir,0x2300);l(a+10,ix.init);hs(a+14,0x1c20,0x1c29);
        l(a+18,t);hs(a+22,0x0600,0x0e00,0xbc30,0xbc02,0x4708);
        hs(t,0xb510,0x1c0c);l(t+4,ix.tick);hs(t+8,0x0600,0x2800,0xd101,0x2000,0xe002,
            0x2002,0x8660,0x2001,0xbc10,0xbc02,0x4708);
    }
    w(ix.header+4,k.events);b(ix.events,2);b(ix.events+2,3);w(ix.events+4,k.objects);w(ix.events+12,k.coords);
    b(ix.objects,id);b(ix.objects+24,4);
    const selectors=[0,1,2],entries=selectors.map(i=>A(0x4400+16*i)),
        tiles=selectors.map(i=>({entry:A(0x1700+32*i),lane:i+1,records:[{},{},{target:tag(k.go)}]})),
        map={headerBegin:k.header,groups:[0],records:[[0,k.events]],objectRows:new Map([[k.objects,{localId:id}]]),
            events:new Map([[k.events,{counts:[2,0,3],pointers:[k.objects,0,k.coords]}]])};
    function edge(p,branch){
        b(p,6);b(p+1,1);w(p+2,branch);
        return {kind:"goto-if",offset:A(p),opcode:6,target:tag(k.ifgo),operands:[1,branch]};
    }
    const branches=selectors.map(i=>({selector:i,root:A(0x1800+64*i),trainerEntry:entries[i],
        lanes:selectors.map(j=>({value:j+1,target:A(0x1a00+16*(i*3+j))}))}));
    const dispatches=branches.map((route,i)=>{
        const release={records:[{},{},{},{},{target:tag(k.stop)}],dialogue:{approach:{id},reward:{word:k.word}},
            removal:{custody:{selector:i},n:{save:mapSlot}}},
            q={...bind,kind:"rival-battle-coordinate-trigger",release,group:0,number:0,common:k.common,
                selectorAt:k.common+45,permanent:0x4031,scratch:0x4002,header:k.header,events:k.events,entries,tiles,branches},
            stream={kind:"offline-map-movement-shape",owner:{id,header:k.header,events:k.events,objectRow:k.objects},
                object:{id,mapSlot,arena,mapGroup:0,mapNumber:0,slots:16,stride:36},
                apply:{handler:tag(k.apply)},wait:{handler:tag(k.wait),continuation:tag(k.cont)},
                action:{dispatcher:k.ad},task:{callback:A(0x3601),slots:16,stride:4}},
            face={kind:"rival-battle-oak-face",frontier:q.selectorAt,compact:{motion:{trigger:q,streams:[stream]}}},
            f=edge(ix.common+50+i*11,route.root),first={start:q.selectorAt,end:f.offset+6,records:[f]};
        return {kind:"rival-battle-post-oak-dispatch",q,face,lanes:route.lanes.map((leg,j)=>{
            const p=leg.target-B,s=edge(route.root-B+5+j*11,leg.target),at=0x3800+16*(i*3+j),
                count=5-i-j,bytes=[...Array(count).fill(0x12),0x10,0x10,254];
            b(p,1);h(p+1,id);w(p+3,A(at));b(p+7,2);h(p+8,0);b(p+10,3);w(p+11,route.trainerEntry);b(p+15,4);
            bytes.forEach((v,k)=>b(at+k,v));
            return {kind:"rival-battle-dispatch-lane",q,face,tile:tiles[j],landing:leg.target,trainer:route.trainerEntry,
                first,second:{start:route.root,end:s.offset+6,records:[s]}};
        })};
    });
    const input={dispatches,worldPlans:[map]},q=discover(rom,input);
    z.ok(q);z.equal(q.lanes.length,9);z.equal(q.handlers.length,2);
    for(const lane of q.lanes){
        z.equal(lane.records.length,3);z.equal(lane.records[2].operands[0],lane.trainer);
        z.equal(lane.frontier,lane.offset+15);z.equal(lane.stream.object.id,id);
    }
    z.equal(discover(rom,{...input,dispatches:[...dispatches.slice(0,2),dispatches[1]]}),null);
    z.equal(discover(rom,{...input,worldPlans:[map,map]}),null);
    z.equal(discover(rom,input,p=>p===q.lanes[0].source),null);
    for(const p of [q.lanes[0].offset+1,q.lanes[4].offset+11,q.lanes[5].source,q.lanes[7].source+q.lanes[7].width-1,
        k.objects,q.handlers[0].cell,q.handlers[1].entries[0]+5]){
        rom[p-0x08000000]^=1;z.equal(discover(rom,input),null,p.toString(16));rom[p-0x08000000]^=1;
    }
    b(entries[0]-B,255);z.ok(discover(rom,input),"trainer opcode is not consulted");
}
console.log("PASS exact nine native final approaches, two relocated stock ABI fixtures and parser-byte independence");
