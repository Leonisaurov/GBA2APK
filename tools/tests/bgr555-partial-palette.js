"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2];
const crt=require("../crt-resource-audit"),prep=require("../bgr555-partial-palette").partialBgr555;
for(const [id,p,leaf,v,tileFn,off,base,secondary,pal] of [
    [0,0x1900,0x1b00,0x740,0x4c0,0x466,0xf00,0x1030,0x05000200],
    [1,0x1922,0x1b42,0x860,0x556,0x478,0x1052,0xf60,0x05000260],
]){
    const b=fs.readFileSync(`${out}/packed-tiles-${id}.gba`),refs=(p+0xa0)&~3,stub=0x1d40,stop=p+78;
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),seq=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(p,r,at,val)=>{h(p,0x4800|r<<8|((at-((p+4)&~3))>>>2));w(at,val);};
    const tileHalt=tileFn-26;
    bl(tileHalt,p);
    seq(p,0,0x4694,0,0x9403,0x0034,0x9b01,0x4463,0x4698,0,0x4699,0,0x469a,0,0,
        0x9302,0x4646,0x9d02,0x0029,0x0030,0x2203,0x3520,0,0,0x3606,0x42a5,0xd1f6,
        0x4648,0x2206,0x4651,0,0,0x2320,0x469c,0x330a,0x44e1,0x469c,0x44e0,0x45b9,0xd1e7,0xe7fe);
    [[0,2,off],[4,6,ROM+base+224],[16,3,pal],[20,3,ROM+secondary],[24,3,ROM+base],[26,7,pal+96]]
        .forEach(([j,r,val],i)=>lit(p+j,r,refs+i*4,val));
    bl(p+42,leaf);bl(p+58,v);
    seq(leaf,0xb510,0x2a05,0xd911,0x1c03,0x404b,0x07db,0xd20d,0x07c3,0xd304,0x880b,0x8003,0x3002,0x3102,
        0x3a01,0x07d4,0x0852,0,0,0,0x0fe2,0xd006,0x3a01,0xd304,0x0052,0x5a8b,0x5283,0x3a02,0xd2fb,
        0xbc10,0xbc08,0x4718);
    h(stub,0x4770);bl(leaf+34,stub);lit(leaf+32,3,(leaf+0x80)&~3,0x03002ef0);
    const color=(r,c)=>((1+id*4+r+c*2)*321)&32767;
    for(let r=0;r<7;r++)for(let c=0;c<7;c++)h(base+32*r+2*c,color(r,c));
    for(let c=0;c<7;c++)h(secondary+c*2,color(8,c));
    const banks=x=>crt.closedPlans(x,true).flatMap(g=>g.rows.flatMap(r=>r.bank?[r.bank]:[])),model=x=>prep(x,banks(x));
    const a=model(b);assert.equal(a.plans.length,1);assert.equal(a.armSites.size,1);assert.equal(a.sites.size,1);
    for(const mutate of [
        x=>x.writeUInt16LE(0x8001,base+4),x=>x.writeUInt16LE(0x43,secondary+20),
        x=>x.writeUInt32LE(ROM+base+192,refs+4),x=>x.writeUInt32LE(pal+64,refs+20),
        x=>x.writeUInt16LE(0x2204,p+38),x=>x.writeUInt16LE(0x2208,p+54),
        x=>x.writeUInt16LE(0x5acb,leaf+48),
    ]){const x=Buffer.from(b);mutate(x);assert.equal(model(x).plans.length,0);}
    const full=Buffer.from(b),p2=0x1d80+id*0x10,src=0x1e80+id*0x20,
        dst=0x05000380-id*0xa0,source=ROM+src, pool=p2+16;
    full.writeUInt16LE(0x2220,p2);
    const localLiteral=(p,reg,slot,value)=>{
        full.writeUInt16LE(0x4800|reg<<8|((slot-((p+4)&~3))/4),p);
        full.writeUInt32LE(value,slot);
    };
    localLiteral(p2+2,1,pool,source);localLiteral(p2+4,0,pool+4,dst);
    const delta=(v-p2-10)>>1;
    full.writeUInt16LE(0xf000|((delta>>11)&2047),p2+6);
    full.writeUInt16LE(0xf800|(delta&2047),p2+8);
    const colors=Array.from({length:16},(_,i)=>i===0?0:((i+9*id)*571)&32767);
    colors.forEach((v,i)=>full.writeUInt16LE(v,src+2*i));
    const fullPlan=model(full), armSite=full.readUInt32LE(v+8)+4;
    assert.equal(fullPlan.plans.length,2);
    assert.deepEqual(fullPlan.plans.find(x=>x.source===source),
        {caller:ROM+p2,arm:armSite,source,destination:dst,rows:1,bytesPerRow:32});
    const lifted=fullPlan.armSites.get(armSite), use=new Function('R','g','Program',
        `if(${lifted.guard}){${lifted.assignment};return true;}return false;`);
    const program={NO_CARTRIDGE:true,ROM_LENGTH:full.length};
    const regs=off=>{const R=Array(16).fill(0);R[0]=dst+off;R[1]=source+off;R[2]=30-off;R[14]=(ROM+p2+10)|1;return R;};
    for(let i=0;i<16;i++){
        const R=regs(2*i);assert.ok(use(R,{cond:c=>c===10},program));
        assert.equal(R[3],colors[i]);assert.equal(R[1],source+2*i+2);
    }
    for(const [reg,value] of [[0,dst-32],[1,source+1],[1,source+32],[2,31],[14,ROM+p2+9]]){
        const R=regs(0);R[reg]=value;const before=R.slice();
        assert.equal(use(R,{cond:()=>true},program),false);assert.deepEqual(R,before);
    }
    assert.equal(use(regs(0),{cond:()=>false},program),false);
    // BG and OBJ share physically aligned RGB555 slots. Check both
    // endpoints of BG, both banks around the seam, and all 16 reads.
    for(const bg of [0x05000000,0x050001e0]){
        const image=Buffer.from(full);
        image.writeUInt32LE(bg,pool+4);
        const bgPlan=model(image);
        assert.equal(bgPlan.plans.find(x=>x.source===source)?.destination,bg);
        const lift=bgPlan.armSites.get(armSite),check=new Function('R','g','Program',
            `if(${lift.guard}){${lift.assignment};return true;}return false;`);
        for(let i=0;i<16;i++){
            const R=regs(2*i);R[0]=bg+2*i;
            assert.equal(check(R,{cond:c=>c===10},program),true);
            assert.equal(R[3],colors[i]);assert.equal(R[1],source+2*i+2);
        }
        const R=regs(0); // same caller/source, but runtime destination crossed to OBJ
        assert.equal(check(R,{cond:()=>true},program),false);
    }
    const bgGuest=Buffer.from(full),bgSlot=0x05000000+0x1e0*id;
    bgGuest.writeUInt32LE(ROM+p2+1,(id?0x2b0:0x240)+0xb0);
    bgGuest.writeUInt32LE(bgSlot,pool+4);
    bgGuest.writeUInt16LE(0xe7fe,p2+10);
    fs.writeFileSync(`${out}/bg-palette-${id}.gba`,bgGuest);
    fs.writeFileSync(`${out}/bg-palette-${id}.expect`,[ROM+p2+10,bgSlot,source,...colors].join(" ")+"\n");
    for(const [position,word,wide] of [
        [p2,0x221e,false],[pool,source+1,true],[pool+4,0x05000382,true],
        [pool+4,0x05000400,true],[pool+4,0x04ffffe0,true],[pool+4,0x050001f0,true],[src+2,0x8000,false],[p2+8,0xf800,false],
    ]){
        const bad=Buffer.from(full);
        if(wide)bad.writeUInt32LE(word,position);else bad.writeUInt16LE(word,position);
        assert.equal(model(bad).plans.length,1);
    }
    fs.writeFileSync(`${out}/partial-palette-${id}.gba`,b);
    fs.writeFileSync(`${out}/partial-palette-${id}.expect`,[ROM+p,ROM+stop,ROM+base,ROM+secondary,off,pal,id].join(" ")+"\n");
    const original=Buffer.from(b);original.writeUInt32LE(ROM+(id===0?0xb00:0xc00),v+8);
    fs.writeFileSync(`${out}/partial-palette-${id}.ref`,original);
}
console.log("PASS two relocated palette owners spanning both bounded physical ranges and 14 negative witnesses; two complete OBJ slots with guard and structural negatives");
